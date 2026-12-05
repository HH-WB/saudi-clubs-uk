// Pure registration rules (no Firebase imports) so `node --test lib/registrations.test.ts` can run them.
import { randomInt } from "node:crypto";

export type RegistrationStatus =
  | "confirmed" // free event, seat held
  | "awaiting_payment" // paid event, seat held until paymentDueAt
  | "payment_submitted" // student says they transferred; organizer must check the bank
  | "cash_pending" // student will pay cash to the organizer
  | "paid" // organizer confirmed the money
  | "waitlist"
  | "expired" // missed the payment deadline, seat released
  | "cancelled";

/** Statuses that hold a seat (counted in the event's seatsTaken). */
export const SEAT_STATUSES: readonly RegistrationStatus[] = [
  "confirmed",
  "awaiting_payment",
  "payment_submitted",
  "cash_pending",
  "paid",
];
/** A registration in one of these can register again (a new seq, at the back of the queue). */
export const ENDED_STATUSES: readonly RegistrationStatus[] = ["expired", "cancelled"];

export const holdsSeat = (s: RegistrationStatus) => SEAT_STATUSES.includes(s);

// No O, 0, I, 1 or L: easy to read out and type into a bank reference.
export const REF_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function randomRefPrefix(): string {
  return Array.from({ length: 3 }, () => REF_ALPHABET[randomInt(REF_ALPHABET.length)]).join("");
}

export function formatReference(prefix: string, seq: number): string {
  return `${prefix}-${String(seq).padStart(4, "0")}`;
}

type EventRules = {
  pricePence: number;
  capacity: number;
  paymentDeadlineHours: number | null;
  startsAt?: Date; // when given, a payment deadline never falls after the event starts
};

/** Deadline for a paid seat taken at `now`. */
export function paymentDueAt(event: EventRules, now: Date): Date {
  if (!event.paymentDeadlineHours) throw new Error("Paid event has no payment deadline");
  const due = now.getTime() + event.paymentDeadlineHours * 3_600_000;
  return new Date(event.startsAt ? Math.min(due, event.startsAt.getTime()) : due);
}

/** Status of someone who gets a seat now (new registration or promotion from the waitlist). */
function seatStatus(event: EventRules, now: Date) {
  return event.pricePence === 0
    ? { status: "confirmed" as const, paymentDueAt: null }
    : { status: "awaiting_payment" as const, paymentDueAt: paymentDueAt(event, now) };
}

/**
 * Decide a new registration from the event and its counters as read inside the transaction.
 * `seq` is the registration's own sequence number (previous regSeq + 1).
 */
export function decideRegistration(
  event: EventRules,
  seatsTaken: number,
  seq: number,
  refPrefix: string,
  now: Date,
): { status: RegistrationStatus; takesSeat: boolean; reference: string; paymentDueAt: Date | null } {
  const reference = formatReference(refPrefix, seq);
  if (seatsTaken >= event.capacity) return { status: "waitlist", takesSeat: false, reference, paymentDueAt: null };
  return { ...seatStatus(event, now), takesSeat: true, reference };
}

export type StudentAction = "submitted" | "cash" | "cancel";

/** New status after a student's own action, or null if the action is not allowed from this status. */
export function applyStudentAction(status: RegistrationStatus, action: StudentAction): RegistrationStatus | null {
  switch (action) {
    case "submitted": // "I transferred"
      return status === "awaiting_payment" || status === "cash_pending" ? "payment_submitted" : null;
    case "cash":
      return status === "awaiting_payment" ? "cash_pending" : null;
    case "cancel":
      // Once money may have moved (submitted or paid), only the organizer can cancel and refund.
      return ["confirmed", "awaiting_payment", "cash_pending", "waitlist"].includes(status) ? "cancelled" : null;
  }
}

export type OrganizerAction = "confirm_payment" | "reject_payment" | "cancel" | "check_in" | "undo_check_in";

/** New status after an organizer action. check_in / undo_check_in keep the status (they set checkedInAt). */
export function applyOrganizerAction(
  status: RegistrationStatus,
  action: OrganizerAction,
): RegistrationStatus | null {
  switch (action) {
    case "confirm_payment": // money seen in the bank or cash received
      return ["awaiting_payment", "payment_submitted", "cash_pending"].includes(status) ? "paid" : null;
    case "reject_payment": // "I transferred" but nothing arrived: back to awaiting payment
      return status === "payment_submitted" ? "awaiting_payment" : null;
    case "cancel":
      return [...SEAT_STATUSES, "waitlist"].includes(status) ? "cancelled" : null;
    case "check_in":
    case "undo_check_in":
      return status === "confirmed" || status === "paid" ? status : null;
  }
}

export type SettlePlan = {
  expired: string[];
  promoted: { id: string; status: RegistrationStatus; paymentDueAt: Date | null }[];
  seatsTaken: number;
};

/**
 * Release unpaid seats past their deadline, then fill free seats from the waitlist in seq order.
 * `awaiting` are the awaiting_payment registrations, `waitlist` the waitlist ones sorted by seq.
 * Nothing changes once the event has started.
 */
export function planSettle(
  event: EventRules & { startsAt: Date },
  seatsTaken: number,
  awaiting: { id: string; paymentDueAt: Date }[],
  waitlist: { id: string }[],
  now: Date,
): SettlePlan {
  if (event.startsAt.getTime() <= now.getTime()) return { expired: [], promoted: [], seatsTaken };
  const expired = awaiting.filter((r) => r.paymentDueAt.getTime() <= now.getTime()).map((r) => r.id);
  let seats = Math.max(0, seatsTaken - expired.length);
  const promoted: SettlePlan["promoted"] = [];
  for (const r of waitlist) {
    if (seats >= event.capacity) break;
    promoted.push({ id: r.id, ...seatStatus(event, now) });
    seats++;
  }
  return { expired, promoted, seatsTaken: seats };
}
