// Pure helpers (no Firebase imports) so `node --test lib/events.test.ts` can run them.

export type Payment = { accountName: string; sortCode: string; accountNumber: string };

export type ValidEvent = {
  clubId: string;
  title: string;
  description: string;
  startsAt: Date;
  location: string;
  capacity: number;
  pricePence: number;
  paymentDeadlineHours: number | null; // null for free events
  payment: Payment | null; // null for free events
};

export type ValidationResult =
  | { ok: true; value: ValidEvent }
  | { ok: false; errors: Record<string, string> };

// Firestore auto IDs and our club slugs; also blocks "/" in document paths.
export const DOC_ID = /^[\w-]{1,100}$/;

const londonParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

// Minutes London is ahead of UTC at this moment: 0 (GMT) or 60 (BST).
function londonOffsetMinutes(utcMs: number): number {
  const p = Object.fromEntries(londonParts.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return Math.round((asUtc - utcMs) / 60000);
}

/**
 * "2026-12-20T19:30" as London wall-clock time -> the UTC moment.
 * Returns null for malformed input and for times skipped by the March clock change.
 * A time repeated by the October change resolves to the earlier one (BST).
 */
export function londonToUtc(local: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const naive = Date.UTC(y, mo - 1, d, h, mi);
  const check = new Date(naive);
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || check.getUTCHours() !== h || check.getUTCMinutes() !== mi) {
    return null; // e.g. 30 February or 24:00
  }
  for (const offset of [60, 0]) {
    const t = naive - offset * 60000;
    if (londonOffsetMinutes(t) === offset) return new Date(t);
  }
  return null;
}

/** "12.5" -> 1250. Integer maths only; at most 2 decimals; null if not a plain non-negative amount. */
export function parsePence(text: string): number | null {
  const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(text);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

function intInRange(text: string, min: number, max: number): number | null {
  if (!/^\d{1,7}$/.test(text)) return null;
  const n = Number(text);
  return n >= min && n <= max ? n : null;
}

const chars = (s: string) => [...s].length;

export function validateEvent(body: unknown, now: Date = new Date()): ValidationResult {
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const str = (k: string) => (typeof b[k] === "string" ? (b[k] as string).trim() : "");
  const errors: Record<string, string> = {};

  const clubId = str("clubId");
  if (!DOC_ID.test(clubId)) errors.clubId = "اختر النادي";

  const title = str("title");
  if (chars(title) < 3 || chars(title) > 100) errors.title = "العنوان يجب أن يكون بين 3 و100 حرف";

  const description = str("description");
  if (chars(description) < 1 || chars(description) > 2000) errors.description = "الوصف مطلوب ولا يتجاوز 2000 حرف";

  const startsAt = londonToUtc(str("startsAt"));
  if (!startsAt) errors.startsAt = "التاريخ والوقت غير صحيح (أو غير موجود بسبب تغيير الساعة)";
  else if (startsAt.getTime() <= now.getTime()) errors.startsAt = "يجب أن يكون الموعد في المستقبل";

  const location = str("location");
  if (chars(location) < 3 || chars(location) > 200) errors.location = "الموقع يجب أن يكون بين 3 و200 حرف";

  const capacity = intInRange(str("capacity"), 1, 1000);
  if (capacity === null) errors.capacity = "العدد يجب أن يكون رقماً صحيحاً بين 1 و1000";

  const pricePence = parsePence(str("price"));
  if (pricePence === null || pricePence > 100000) {
    errors.price = "السعر يجب أن يكون بين 0 و1000 جنيه، بمنزلتين عشريتين كحد أقصى";
  }

  // Payment deadline and bank details only matter for paid events; for free ones they are ignored and never stored.
  let paymentDeadlineHours: number | null = null;
  let payment: Payment | null = null;
  if (pricePence !== 0) {
    paymentDeadlineHours = intInRange(str("paymentDeadlineHours"), 1, 168);
    if (paymentDeadlineHours === null) errors.paymentDeadlineHours = "مهلة الدفع يجب أن تكون عدد ساعات صحيحاً بين 1 و168";
    const accountName = str("accountName");
    const sortCode = str("sortCode").replace(/[\s-]/g, "");
    const accountNumber = str("accountNumber").replace(/\s/g, "");
    if (chars(accountName) < 2 || chars(accountName) > 70) errors.accountName = "اسم صاحب الحساب يجب أن يكون بين 2 و70 حرف";
    if (!/^\d{6}$/.test(sortCode)) errors.sortCode = "رمز الفرع (Sort code) يجب أن يكون 6 أرقام";
    if (!/^\d{8}$/.test(accountNumber)) errors.accountNumber = "رقم الحساب يجب أن يكون 8 أرقام";
    payment = { accountName, sortCode, accountNumber };
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      clubId,
      title,
      description,
      startsAt: startsAt!,
      location,
      capacity: capacity!,
      pricePence: pricePence!,
      paymentDeadlineHours,
      payment,
    },
  };
}
