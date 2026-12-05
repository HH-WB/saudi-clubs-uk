import { FieldValue, type DocumentReference, type DocumentSnapshot, type Timestamp } from "firebase-admin/firestore";
import { adminDb, tokenFromRequest } from "@/lib/firebase-admin";
import { DOC_ID } from "@/lib/events";
import {
  ENDED_STATUSES,
  applyStudentAction,
  decideRegistration,
  holdsSeat,
  randomRefPrefix,
  type RegistrationStatus,
  type StudentAction,
} from "@/lib/registrations";
import { eventRules, readSettle, writeSettle } from "@/lib/registration-store";

type Ctx = RouteContext<"/api/events/[id]/registration">;
type Outcome = { status: number; message?: string };

const error = (status: number, message: string) => Response.json({ error: message }, { status });
const STUDENT_ACTIONS: StudentAction[] = ["submitted", "cash", "cancel"];

/** The requester's own registration as the page shows it. Bank details only while a paid seat awaits payment. */
async function view(eventRef: DocumentReference, event: DocumentSnapshot, reg: DocumentSnapshot) {
  const status: RegistrationStatus = reg.get("status");
  const out: Record<string, unknown> = {
    status,
    reference: reg.get("reference"),
    checkedIn: Boolean(reg.get("checkedInAt")),
  };
  if (status === "waitlist") {
    const ahead = await eventRef
      .collection("registrations")
      .where("status", "==", "waitlist")
      .where("seq", "<", reg.get("seq"))
      .count()
      .get();
    out.waitlistPosition = ahead.data().count + 1;
  }
  if (status === "awaiting_payment" && event.get("pricePence") > 0) {
    out.paymentDueAt = (reg.get("paymentDueAt") as Timestamp).toDate().toISOString();
    out.payment = (await eventRef.collection("private").doc("payment").get()).data() ?? null;
  }
  return out;
}

async function load(request: Request, ctx: Ctx) {
  const token = await tokenFromRequest(request);
  const { id } = await ctx.params;
  if (!DOC_ID.test(id)) return { token, eventRef: null };
  return { token, eventRef: adminDb.collection("events").doc(id) };
}

/** Always sends the current registration back, also with an error, so the page never shows a stale status. */
async function respond(eventRef: DocumentReference, regRef: DocumentReference, outcome: Outcome) {
  const [event, reg] = await adminDb.getAll(eventRef, regRef);
  if (!event.exists) return error(404, "الفعالية غير موجودة");
  const registration = reg.exists ? await view(eventRef, event, reg) : null;
  return Response.json(
    outcome.message === undefined ? { registration } : { registration, error: outcome.message },
    { status: outcome.status },
  );
}

// Every write path reads and writes the event doc inside a transaction, so Firestore serializes them:
// counters are never stale, two people cannot take the last seat, and seq follows commit order.
// Each one also settles the event first (expired unpaid seats go to the waitlist), so nothing needs a scheduler.

export async function GET(request: Request, ctx: Ctx) {
  const { token, eventRef } = await load(request, ctx);
  if (!token) return error(401, "يجب تسجيل الدخول");
  if (!eventRef) return error(404, "الفعالية غير موجودة");
  const regRef = eventRef.collection("registrations").doc(token.uid);

  const outcome = await adminDb.runTransaction(async (tx): Promise<Outcome> => {
    const event = await tx.get(eventRef);
    if (!event.exists) return { status: 404, message: "الفعالية غير موجودة" };
    const reads = await readSettle(tx, eventRef);
    const before: number = event.get("seatsTaken") ?? 0;
    const after = writeSettle(tx, eventRef, event, reads, before, new Date());
    if (after !== before) tx.update(eventRef, { seatsTaken: after });
    return { status: 200 };
  });
  return respond(eventRef, regRef, outcome);
}

export async function POST(request: Request, ctx: Ctx) {
  const { token, eventRef } = await load(request, ctx);
  if (!token) return error(401, "يجب تسجيل الدخول");
  if (!eventRef) return error(404, "الفعالية غير موجودة");
  const regRef = eventRef.collection("registrations").doc(token.uid);

  const outcome = await adminDb.runTransaction(async (tx): Promise<Outcome> => {
    const [event, reg] = await tx.getAll(eventRef, regRef);
    if (!event.exists) return { status: 404, message: "الفعالية غير موجودة" };
    const again = reg.exists && ENDED_STATUSES.includes(reg.get("status"));
    if (reg.exists && !again) return { status: 200 };
    if (event.get("status") !== "open") return { status: 409, message: "التسجيل مغلق" };
    const now = new Date();
    if ((event.get("startsAt") as Timestamp).toMillis() <= now.getTime()) {
      return { status: 409, message: "بدأت الفعالية، انتهى التسجيل" };
    }

    // Settle first, so people already waiting get freed seats before a newcomer.
    const reads = await readSettle(tx, eventRef);
    const seatsTaken = writeSettle(tx, eventRef, event, reads, event.get("seatsTaken") ?? 0, now);

    const refPrefix: string = event.get("refPrefix") ?? randomRefPrefix(); // events created before refPrefix existed
    const seq: number = (event.get("regSeq") ?? 0) + 1;
    const decision = decideRegistration(eventRules(event), seatsTaken, seq, refPrefix, now);

    tx.update(eventRef, { refPrefix, regSeq: seq, seatsTaken: seatsTaken + (decision.takesSeat ? 1 : 0) });
    // A cancelled or expired registration starts over at the back of the queue.
    tx.set(regRef, {
      seq,
      reference: decision.reference,
      status: decision.status,
      name: typeof token.name === "string" ? token.name : null,
      email: token.email ?? null,
      createdAt: FieldValue.serverTimestamp(),
      paymentDueAt: decision.paymentDueAt,
    });
    return { status: 201 };
  });
  return respond(eventRef, regRef, outcome);
}

/** The student's own actions: "submitted" (I transferred), "cash", "cancel". */
export async function PATCH(request: Request, ctx: Ctx) {
  const { token, eventRef } = await load(request, ctx);
  if (!token) return error(401, "يجب تسجيل الدخول");
  if (!eventRef) return error(404, "الفعالية غير موجودة");
  const body = await request.json().catch(() => null);
  const action = body?.action as StudentAction;
  if (!STUDENT_ACTIONS.includes(action)) return error(400, "طلب غير صالح");
  const regRef = eventRef.collection("registrations").doc(token.uid);

  const outcome = await adminDb.runTransaction(async (tx): Promise<Outcome> => {
    const [event, reg] = await tx.getAll(eventRef, regRef);
    if (!event.exists) return { status: 404, message: "الفعالية غير موجودة" };
    if (!reg.exists) return { status: 404, message: "لست مسجلاً في هذه الفعالية" };
    const reads = await readSettle(tx, eventRef);
    const now = new Date();

    // The deadline may have passed without anyone loading the page; treat it as expired.
    let status: RegistrationStatus = reg.get("status");
    const due = reg.get("paymentDueAt") as Timestamp | null;
    if (status === "awaiting_payment" && due && due.toMillis() <= now.getTime()) status = "expired";

    const next = applyStudentAction(status, action);
    if (!next) {
      // Still settle, so an expired seat is released even when the action is refused.
      const before: number = event.get("seatsTaken") ?? 0;
      const after = writeSettle(tx, eventRef, event, reads, before, now);
      if (after !== before) tx.update(eventRef, { seatsTaken: after });
      return {
        status: 409,
        message: status === "expired" ? "انتهت مهلة الدفع وأُلغي الحجز" : "لا يمكن تنفيذ هذا الإجراء الآن",
      };
    }

    const freed = holdsSeat(status) && !holdsSeat(next) ? 1 : 0;
    const seatsTaken = writeSettle(tx, eventRef, event, reads, (event.get("seatsTaken") ?? 0) - freed, now, regRef.id);
    tx.update(eventRef, { seatsTaken });
    tx.update(regRef, {
      status: next,
      ...(next === "cancelled" ? { endedAt: now } : {}),
      ...(next === "payment_submitted" ? { submittedAt: now } : {}),
      ...(next !== "awaiting_payment" ? { paymentDueAt: null } : {}),
    });
    return { status: 200 };
  });
  return respond(eventRef, regRef, outcome);
}
