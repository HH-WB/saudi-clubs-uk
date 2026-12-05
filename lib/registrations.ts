// Pure registration rules (no Firebase imports) so `node --test lib/registrations.test.ts` can run them.
import { randomInt } from "node:crypto";

export type RegistrationStatus = "confirmed" | "awaiting_payment" | "waitlist";

// No O, 0, I, 1 or L: easy to read out and type into a bank reference.
export const REF_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function randomRefPrefix(): string {
  return Array.from({ length: 3 }, () => REF_ALPHABET[randomInt(REF_ALPHABET.length)]).join("");
}

export function formatReference(prefix: string, seq: number): string {
  return `${prefix}-${String(seq).padStart(4, "0")}`;
}

/**
 * Decide a new registration from the event and its counters as read inside the transaction.
 * `seq` is the registration's own sequence number (previous regSeq + 1).
 */
export function decideRegistration(
  event: { pricePence: number; capacity: number; paymentDeadlineHours: number | null },
  seatsTaken: number,
  seq: number,
  refPrefix: string,
  now: Date,
): { status: RegistrationStatus; takesSeat: boolean; reference: string; paymentDueAt: Date | null } {
  const reference = formatReference(refPrefix, seq);
  if (seatsTaken >= event.capacity) return { status: "waitlist", takesSeat: false, reference, paymentDueAt: null };
  if (event.pricePence === 0) return { status: "confirmed", takesSeat: true, reference, paymentDueAt: null };
  if (!event.paymentDeadlineHours) throw new Error("Paid event has no payment deadline");
  const paymentDueAt = new Date(now.getTime() + event.paymentDeadlineHours * 3_600_000);
  return { status: "awaiting_payment", takesSeat: true, reference, paymentDueAt };
}
