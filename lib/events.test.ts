// Run: node --test lib/events.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { londonToUtc, parsePence, validateEvent } from "./events.ts";

const iso = (s: string) => londonToUtc(s)?.toISOString() ?? null;

test("londonToUtc handles GMT, BST and both clock changes", () => {
  assert.equal(iso("2026-12-20T19:30"), "2026-12-20T19:30:00.000Z"); // winter, GMT
  assert.equal(iso("2026-07-01T19:30"), "2026-07-01T18:30:00.000Z"); // summer, BST
  assert.equal(iso("2026-03-29T01:30"), null); // skipped hour in March
  assert.equal(iso("2026-03-29T02:00"), "2026-03-29T01:00:00.000Z"); // first BST minute
  assert.equal(iso("2026-10-25T01:30"), "2026-10-25T00:30:00.000Z"); // repeated hour: earlier (BST)
  assert.equal(iso("2026-10-25T02:00"), "2026-10-25T02:00:00.000Z"); // back on GMT
});

test("londonToUtc rejects malformed input", () => {
  for (const s of ["2026-02-30T10:00", "2026-12-20T24:00", "2026-12-20 19:30", "2026-12-20T19:30Z", ""]) {
    assert.equal(londonToUtc(s), null, s);
  }
});

test("parsePence uses integer maths", () => {
  assert.equal(parsePence("12.5"), 1250);
  assert.equal(parsePence("19.99"), 1999);
  assert.equal(parsePence("0.1"), 10);
  assert.equal(parsePence("0"), 0);
  assert.equal(parsePence("0.00"), 0);
  assert.equal(parsePence("1000"), 100000);
  for (const s of ["1.234", "-1", "1e3", "abc", ".5", "5.", " 5", ""]) assert.equal(parsePence(s), null, s);
});

const now = new Date("2026-12-01T12:00:00Z");
const paid = {
  clubId: "leicester",
  title: "عشاء النادي",
  description: "لقاء شهري",
  startsAt: "2026-12-20T19:30",
  location: "Leicester",
  capacity: "40",
  price: "12.50",
  paymentDeadlineHours: "48",
  accountName: "Saudi Club Leicester",
  sortCode: "12-34 56",
  accountNumber: "1234 5678",
};

test("paid event: valid input, bank details normalised", () => {
  const r = validateEvent(paid, now);
  assert.ok(r.ok);
  assert.equal(r.value.pricePence, 1250);
  assert.equal(r.value.capacity, 40);
  assert.equal(r.value.startsAt.toISOString(), "2026-12-20T19:30:00.000Z");
  assert.deepEqual(r.value.payment, { accountName: "Saudi Club Leicester", sortCode: "123456", accountNumber: "12345678" });
});

test("paid event: bank details are required", () => {
  const r = validateEvent({ ...paid, accountName: "", sortCode: "12345", accountNumber: "" }, now);
  assert.ok(!r.ok);
  assert.deepEqual(Object.keys(r.errors).sort(), ["accountName", "accountNumber", "sortCode"]);
});

test("free event: bank details and deadline not required, both null", () => {
  for (const price of ["0", "0.00"]) {
    const r = validateEvent(
      { ...paid, price, paymentDeadlineHours: "", accountName: "", sortCode: "", accountNumber: "" },
      now,
    );
    assert.ok(r.ok, price);
    assert.equal(r.value.pricePence, 0);
    assert.equal(r.value.paymentDeadlineHours, null);
    assert.equal(r.value.payment, null);
  }
});

test("free event: bank details and deadline sent anyway are dropped", () => {
  const r = validateEvent({ ...paid, price: "0" }, now);
  assert.ok(r.ok);
  assert.equal(r.value.paymentDeadlineHours, null);
  assert.equal(r.value.payment, null);
});

test("paid event: deadline still required", () => {
  const r = validateEvent({ ...paid, paymentDeadlineHours: "" }, now);
  assert.ok(!r.ok);
  assert.deepEqual(Object.keys(r.errors), ["paymentDeadlineHours"]);
});

test("paid event: deadline kept", () => {
  const r = validateEvent(paid, now);
  assert.ok(r.ok);
  assert.equal(r.value.paymentDeadlineHours, 48);
});

test("free event: still validates every other field", () => {
  const r = validateEvent({ ...paid, price: "0", capacity: "0" }, now);
  assert.ok(!r.ok);
  assert.deepEqual(Object.keys(r.errors), ["capacity"]);
});

test("rejects out-of-range and bad fields", () => {
  const r = validateEvent(
    {
      ...paid,
      clubId: "a/b",
      title: "ab",
      startsAt: "2026-11-30T10:00",
      capacity: "1.5",
      price: "1000.01",
      paymentDeadlineHours: "169",
    },
    now,
  );
  assert.ok(!r.ok);
  assert.deepEqual(Object.keys(r.errors).sort(), ["capacity", "clubId", "paymentDeadlineHours", "price", "startsAt", "title"]);
});

test("non-object body fails without throwing", () => {
  for (const body of [null, "x", 42, []]) assert.ok(!validateEvent(body, now).ok);
});
