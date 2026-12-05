import "server-only";
import type { DocumentReference, DocumentSnapshot, Timestamp, Transaction } from "firebase-admin/firestore";
import { planSettle } from "@/lib/registrations";

/** Max waitlist entries read per settle; more than any event's capacity. */
const WAITLIST_READ_LIMIT = 1000;

export type SettleReads = {
  awaiting: { id: string; paymentDueAt: Date }[];
  waitlist: { id: string }[];
};

export const eventRules = (event: DocumentSnapshot) => ({
  pricePence: event.get("pricePence") as number,
  capacity: event.get("capacity") as number,
  paymentDeadlineHours: (event.get("paymentDeadlineHours") ?? null) as number | null,
  startsAt: (event.get("startsAt") as Timestamp).toDate(),
});

/** Transaction reads for settling an event. Call after the transaction's other reads, before any write. */
export async function readSettle(tx: Transaction, eventRef: DocumentReference): Promise<SettleReads> {
  const regs = eventRef.collection("registrations");
  const [awaiting, waitlist] = await Promise.all([
    tx.get(regs.where("status", "==", "awaiting_payment")),
    tx.get(regs.where("status", "==", "waitlist").orderBy("seq").limit(WAITLIST_READ_LIMIT)),
  ]);
  return {
    awaiting: awaiting.docs
      .filter((d) => d.get("paymentDueAt")) // defensive: no deadline means it never expires
      .map((d) => ({ id: d.id, paymentDueAt: (d.get("paymentDueAt") as Timestamp).toDate() })),
    waitlist: waitlist.docs.map((d) => ({ id: d.id })),
  };
}

/**
 * Expire unpaid seats and promote the waitlist, writing the registration changes.
 * `seatsTaken` is the count after the caller's own change (e.g. minus one for a cancel);
 * `skipId` is a registration the caller is already writing. Returns the new seatsTaken:
 * the caller writes it to the event doc together with its own event changes.
 */
export function writeSettle(
  tx: Transaction,
  eventRef: DocumentReference,
  event: DocumentSnapshot,
  reads: SettleReads,
  seatsTaken: number,
  now: Date,
  skipId?: string,
): number {
  const plan = planSettle(
    eventRules(event),
    seatsTaken,
    reads.awaiting.filter((r) => r.id !== skipId),
    reads.waitlist.filter((r) => r.id !== skipId),
    now,
  );
  const regs = eventRef.collection("registrations");
  for (const id of plan.expired) tx.update(regs.doc(id), { status: "expired", endedAt: now });
  for (const p of plan.promoted) {
    tx.update(regs.doc(p.id), { status: p.status, paymentDueAt: p.paymentDueAt, promotedAt: now });
  }
  return plan.seatsTaken;
}
