import type { Timestamp } from "firebase-admin/firestore";
import { adminDb, tokenFromRequest } from "@/lib/firebase-admin";
import { DOC_ID } from "@/lib/events";
import { isEventOrganizer } from "@/lib/organizer";
import {
  applyOrganizerAction,
  holdsSeat,
  paymentDueAt,
  type OrganizerAction,
  type RegistrationStatus,
} from "@/lib/registrations";
import { eventRules, readSettle, writeSettle } from "@/lib/registration-store";

const ACTIONS: OrganizerAction[] = ["confirm_payment", "reject_payment", "cancel", "check_in", "undo_check_in"];
const error = (status: number, message: string) => Response.json({ error: message }, { status });

const iso = (t: unknown) => (t ? (t as Timestamp).toDate().toISOString() : null);

// One registration, for the QR check-in page the organizer opens by scanning the student's code.
export async function GET(request: Request, ctx: RouteContext<"/api/organizer/events/[id]/registrations/[uid]">) {
  const uid = (await tokenFromRequest(request))?.uid;
  if (!uid) return error(401, "يجب تسجيل الدخول");
  const { id, uid: regId } = await ctx.params;
  if (!DOC_ID.test(id) || !DOC_ID.test(regId)) return error(404, "غير موجود");
  const eventRef = adminDb.collection("events").doc(id);
  if (!(await isEventOrganizer(uid, eventRef))) return error(403, "لست منظماً لهذه الفعالية");

  const [event, reg] = await adminDb.getAll(eventRef, eventRef.collection("registrations").doc(regId));
  if (!reg.exists) return error(404, "هذا الشخص غير مسجل في الفعالية");
  return Response.json({
    event: { id, title: event.get("title") as string, pricePence: event.get("pricePence") as number },
    registration: {
      uid: regId,
      reference: reg.get("reference") as string,
      status: reg.get("status") as string,
      name: (reg.get("name") ?? null) as string | null,
      email: (reg.get("email") ?? null) as string | null,
      checkedInAt: iso(reg.get("checkedInAt")),
    },
  });
}

// An organizer acts on one registration: confirm or reject a payment, cancel, or check in.
export async function PATCH(request: Request, ctx: RouteContext<"/api/organizer/events/[id]/registrations/[uid]">) {
  const uid = (await tokenFromRequest(request))?.uid;
  if (!uid) return error(401, "يجب تسجيل الدخول");
  const { id, uid: regId } = await ctx.params;
  if (!DOC_ID.test(id) || !DOC_ID.test(regId)) return error(404, "غير موجود");
  const action = (await request.json().catch(() => null))?.action as OrganizerAction;
  if (!ACTIONS.includes(action)) return error(400, "طلب غير صالح");

  const eventRef = adminDb.collection("events").doc(id);
  if (!(await isEventOrganizer(uid, eventRef))) return error(403, "لست منظماً لهذه الفعالية");
  const regRef = eventRef.collection("registrations").doc(regId);

  const message = await adminDb.runTransaction(async (tx): Promise<string | null> => {
    const [event, reg] = await tx.getAll(eventRef, regRef);
    if (!event.exists || !reg.exists) return "التسجيل غير موجود";
    const reads = await readSettle(tx, eventRef);
    const now = new Date();
    const status: RegistrationStatus = reg.get("status");
    const next = applyOrganizerAction(status, action);
    if (!next) return "لا يمكن تنفيذ هذا الإجراء على هذا التسجيل";

    const freed = holdsSeat(status) && !holdsSeat(next) ? 1 : 0;
    const seatsTaken = writeSettle(tx, eventRef, event, reads, (event.get("seatsTaken") ?? 0) - freed, now, regId);
    tx.update(eventRef, { seatsTaken });
    tx.update(regRef, {
      status: next,
      ...(action === "confirm_payment" ? { paidAt: now, confirmedBy: uid, paymentDueAt: null } : {}),
      // Rejected "I transferred": a fresh deadline from now, so the student can fix it.
      ...(action === "reject_payment" ? { paymentDueAt: paymentDueAt(eventRules(event), now), submittedAt: null } : {}),
      ...(action === "cancel" ? { endedAt: now, cancelledBy: uid, paymentDueAt: null } : {}),
      ...(action === "check_in" ? { checkedInAt: now } : {}),
      ...(action === "undo_check_in" ? { checkedInAt: null } : {}),
    });
    return null;
  });

  return message ? error(409, message) : Response.json({ ok: true });
}
