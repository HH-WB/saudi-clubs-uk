// Run: node --test lib/registrations.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  REF_ALPHABET,
  applyOrganizerAction,
  applyStudentAction,
  decideRegistration,
  formatReference,
  planSettle,
  randomRefPrefix,
} from "./registrations.ts";

const now = new Date("2026-12-05T10:00:00Z");
const free = { pricePence: 0, capacity: 2, paymentDeadlineHours: null };
const paid = { pricePence: 1250, capacity: 2, paymentDeadlineHours: 48 };

test("free event with a seat: confirmed, no deadline", () => {
  assert.deepEqual(decideRegistration(free, 0, 1, "K7P", now), {
    status: "confirmed",
    takesSeat: true,
    reference: "K7P-0001",
    paymentDueAt: null,
  });
});

test("paid event with a seat: awaiting_payment, due now + deadline hours", () => {
  const d = decideRegistration(paid, 0, 7, "K7P", now);
  assert.equal(d.status, "awaiting_payment");
  assert.equal(d.takesSeat, true);
  assert.equal(d.reference, "K7P-0007");
  assert.equal(d.paymentDueAt?.toISOString(), "2026-12-07T10:00:00.000Z");
});

test("last seat is taken, the next one waits", () => {
  assert.equal(decideRegistration(paid, 1, 2, "K7P", now).status, "awaiting_payment");
  const full = decideRegistration(paid, 2, 3, "K7P", now);
  assert.deepEqual(full, { status: "waitlist", takesSeat: false, reference: "K7P-0003", paymentDueAt: null });
  assert.equal(decideRegistration(free, 2, 3, "K7P", now).status, "waitlist");
});

test("paid event without a deadline is a data error", () => {
  assert.throws(() => decideRegistration({ ...paid, paymentDeadlineHours: null }, 0, 1, "K7P", now));
});

test("reference format", () => {
  assert.equal(formatReference("K7P", 7), "K7P-0007");
  assert.equal(formatReference("K7P", 9999), "K7P-9999");
  assert.equal(formatReference("K7P", 12345), "K7P-12345");
});

test("prefix uses 3 unambiguous characters", () => {
  for (const c of "O0I1L") assert.ok(!REF_ALPHABET.includes(c), c);
  const seen = new Set<string>();
  for (let i = 0; i < 500; i++) {
    const p = randomRefPrefix();
    assert.match(p, /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{3}$/);
    seen.add(p);
  }
  assert.ok(seen.size > 400); // random, not constant
});

test("payment deadline never falls after the event starts", () => {
  const startsSoon = { ...paid, startsAt: new Date("2026-12-05T20:00:00Z") };
  assert.equal(decideRegistration(startsSoon, 0, 1, "K7P", now).paymentDueAt?.toISOString(), "2026-12-05T20:00:00.000Z");
});

test("student actions", () => {
  assert.equal(applyStudentAction("awaiting_payment", "submitted"), "payment_submitted");
  assert.equal(applyStudentAction("cash_pending", "submitted"), "payment_submitted");
  assert.equal(applyStudentAction("awaiting_payment", "cash"), "cash_pending");
  assert.equal(applyStudentAction("waitlist", "cancel"), "cancelled");
  assert.equal(applyStudentAction("confirmed", "cancel"), "cancelled");
  // Not allowed: once money may have moved, or from an ended status.
  assert.equal(applyStudentAction("payment_submitted", "cancel"), null);
  assert.equal(applyStudentAction("paid", "cancel"), null);
  assert.equal(applyStudentAction("waitlist", "submitted"), null);
  assert.equal(applyStudentAction("expired", "cash"), null);
});

test("organizer actions", () => {
  assert.equal(applyOrganizerAction("payment_submitted", "confirm_payment"), "paid");
  assert.equal(applyOrganizerAction("cash_pending", "confirm_payment"), "paid");
  assert.equal(applyOrganizerAction("payment_submitted", "reject_payment"), "awaiting_payment");
  assert.equal(applyOrganizerAction("paid", "cancel"), "cancelled");
  assert.equal(applyOrganizerAction("paid", "check_in"), "paid");
  assert.equal(applyOrganizerAction("awaiting_payment", "check_in"), null);
  assert.equal(applyOrganizerAction("cancelled", "confirm_payment"), null);
});

const at = (h: number) => new Date(now.getTime() + h * 3_600_000);
const event = { ...paid, capacity: 2, startsAt: at(72) };

test("settle: expired seats go to the waitlist in order", () => {
  const plan = planSettle(
    event,
    2,
    [
      { id: "late", paymentDueAt: at(-1) },
      { id: "ontime", paymentDueAt: at(5) },
    ],
    [{ id: "w1" }, { id: "w2" }],
    now,
  );
  assert.deepEqual(plan.expired, ["late"]);
  assert.deepEqual(
    plan.promoted.map((p) => [p.id, p.status, p.paymentDueAt?.toISOString()]),
    [["w1", "awaiting_payment", at(48).toISOString()]],
  );
  assert.equal(plan.seatsTaken, 2);
});

test("settle: a freed seat (e.g. a cancel) promotes; free events confirm straight away", () => {
  const plan = planSettle({ ...event, pricePence: 0, paymentDeadlineHours: null }, 1, [], [{ id: "w1" }, { id: "w2" }], now);
  assert.deepEqual(plan.promoted, [{ id: "w1", status: "confirmed", paymentDueAt: null }]);
  assert.equal(plan.seatsTaken, 2);
});

test("settle: nothing changes once the event has started", () => {
  const plan = planSettle({ ...event, startsAt: at(-1) }, 2, [{ id: "late", paymentDueAt: at(-2) }], [{ id: "w1" }], now);
  assert.deepEqual(plan, { expired: [], promoted: [], seatsTaken: 2 });
});
