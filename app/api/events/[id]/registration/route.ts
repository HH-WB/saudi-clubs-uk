import { FieldValue, type DocumentReference, type DocumentSnapshot, type Timestamp } from "firebase-admin/firestore";
import { adminDb, tokenFromRequest } from "@/lib/firebase-admin";
import { DOC_ID } from "@/lib/events";
import { decideRegistration, randomRefPrefix } from "@/lib/registrations";

type Ctx = RouteContext<"/api/events/[id]/registration">;

const error = (status: number, message: string) => Response.json({ error: message }, { status });

/** The requester's own registration as the page shows it. Bank details only while a paid seat awaits payment. */
async function view(eventRef: DocumentReference, event: DocumentSnapshot, reg: DocumentSnapshot) {
  const status: string = reg.get("status");
  const out: Record<string, unknown> = { status, reference: reg.get("reference") };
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

export async function GET(request: Request, ctx: Ctx) {
  const { token, eventRef } = await load(request, ctx);
  if (!token) return error(401, "يجب تسجيل الدخول");
  if (!eventRef) return error(404, "الفعالية غير موجودة");

  const [event, reg] = await adminDb.getAll(eventRef, eventRef.collection("registrations").doc(token.uid));
  if (!event.exists) return error(404, "الفعالية غير موجودة");
  return Response.json({ registration: reg.exists ? await view(eventRef, event, reg) : null });
}

export async function POST(request: Request, ctx: Ctx) {
  const { token, eventRef } = await load(request, ctx);
  if (!token) return error(401, "يجب تسجيل الدخول");
  if (!eventRef) return error(404, "الفعالية غير موجودة");
  const regRef = eventRef.collection("registrations").doc(token.uid);

  // Every registration reads and writes the event doc, so Firestore serializes them:
  // counters are never stale, two people cannot take the last seat, and seq follows commit order.
  const outcome = await adminDb.runTransaction(async (tx) => {
    const [event, reg] = await tx.getAll(eventRef, regRef);
    if (!event.exists) return { status: 404, message: "الفعالية غير موجودة" };
    if (reg.exists) return { status: 200 };
    if (event.get("status") !== "open") return { status: 409, message: "التسجيل مغلق" };
    if ((event.get("startsAt") as Timestamp).toMillis() <= Date.now()) {
      return { status: 409, message: "بدأت الفعالية، انتهى التسجيل" };
    }

    const refPrefix: string = event.get("refPrefix") ?? randomRefPrefix(); // events created before refPrefix existed
    const seatsTaken: number = event.get("seatsTaken") ?? 0;
    const seq: number = (event.get("regSeq") ?? 0) + 1;
    const decision = decideRegistration(
      {
        pricePence: event.get("pricePence"),
        capacity: event.get("capacity"),
        paymentDeadlineHours: event.get("paymentDeadlineHours") ?? null,
      },
      seatsTaken,
      seq,
      refPrefix,
      new Date(),
    );

    tx.update(eventRef, { refPrefix, regSeq: seq, seatsTaken: seatsTaken + (decision.takesSeat ? 1 : 0) });
    tx.create(regRef, {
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

  if (outcome.message !== undefined) return error(outcome.status, outcome.message);
  const [event, reg] = await adminDb.getAll(eventRef, regRef);
  return Response.json({ registration: await view(eventRef, event, reg) }, { status: outcome.status });
}
