"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import qrcode from "qrcode-generator";

type Status =
  | "confirmed"
  | "awaiting_payment"
  | "payment_submitted"
  | "cash_pending"
  | "paid"
  | "waitlist"
  | "expired"
  | "cancelled";
type Action = "submitted" | "cash" | "cancel";

type Registration = {
  status: Status;
  reference: string;
  checkedIn: boolean;
  waitlistPosition?: number;
  paymentDueAt?: string;
  payment?: { accountName: string; sortCode: string; accountNumber: string } | null;
};

const GENERIC_ERROR = "حدث خطأ، حاول مرة أخرى";
const STATUS_TEXT: Record<Status, string> = {
  confirmed: "تم تأكيد تسجيلك",
  awaiting_payment: "مقعدك محجوز بانتظار الدفع",
  payment_submitted: "بانتظار تأكيد المنظم لاستلام التحويل",
  cash_pending: "مقعدك محجوز، والدفع كاش",
  paid: "تم تأكيد الدفع، مقعدك مؤكد",
  waitlist: "أنت في قائمة الانتظار",
  expired: "انتهت مهلة الدفع وأُلغي الحجز",
  cancelled: "ألغيت تسجيلك",
};
const STATUS_NOTE: Partial<Record<Status, string>> = {
  payment_submitted: "بيراجع المنظم كشف الحساب ويأكد. لو احتجت تلغي، تواصل معه.",
  cash_pending: "ادفع المبلغ كاش للمنظم قبل الفعالية أو عند الحضور. وإذا حوّلت بدال الكاش، اضغط \"حوّلت المبلغ\".",
  paid: "لو احتجت تلغي أو تسترد المبلغ، تواصل مع المنظم.",
  waitlist: "لو انفتح مقعد، بتنتقل له تلقائياً حسب ترتيبك. ارجع لهالصفحة عشان تشوف حالتك.",
  expired: "تقدر تسجل من جديد، وبتدخل آخر الطابور.",
};
const CAN_CANCEL: Status[] = ["confirmed", "awaiting_payment", "cash_pending", "waitlist"];
const HAS_SEAT: Status[] = ["confirmed", "awaiting_payment", "payment_submitted", "cash_pending", "paid"];

/** QR for the door: the organizer scans it with the phone camera, which opens the check-in page. */
function CheckInQr({ url }: { url: string }) {
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  return (
    <div className="space-y-2 rounded-lg border border-gray-200 p-4 text-center">
      <p className="font-medium">رمز الدخول</p>
      <div
        className="mx-auto w-56"
        // SVG built locally from our own URL, no user input inside.
        dangerouslySetInnerHTML={{ __html: qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true }) }}
      />
      <p className="text-sm text-gray-600">ورّه للمنظم عند الدخول</p>
    </div>
  );
}

const dueFormat = new Intl.DateTimeFormat("ar", {
  timeZone: "Europe/London",
  dateStyle: "full",
  timeStyle: "short",
});

const buttonClass =
  "block w-full rounded-lg bg-green-700 py-3 text-center font-medium text-white hover:bg-green-600 disabled:opacity-50";
const secondaryClass =
  "block w-full rounded-lg border border-gray-300 py-3 text-center font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50";
const dangerClass =
  "block w-full rounded-lg py-2 text-center text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50";

export default function RegisterPanel({ eventId, clubId }: { eventId: string; clubId: string }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  // undefined = still loading; null = not registered.
  const [registration, setRegistration] = useState<Registration | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [organizer, setOrganizer] = useState(false);

  async function call(method: "GET" | "POST" | "PATCH", u: User, action?: Action) {
    const res = await fetch(`/api/events/${eventId}/registration`, {
      method,
      headers: {
        Authorization: `Bearer ${await u.getIdToken()}`,
        ...(action ? { "Content-Type": "application/json" } : {}),
      },
      body: action ? JSON.stringify({ action }) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return {
      registration: data.registration as Registration | null | undefined,
      error: res.ok ? "" : ((data.error as string | undefined) ?? GENERIC_ERROR),
    };
  }

  useEffect(() => onAuthStateChanged(auth, setUser), []);

  // Organizers of this event's club get a shortcut to its dashboard.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    user
      .getIdToken()
      .then((t) => fetch("/api/organizer/clubs", { headers: { Authorization: `Bearer ${t}` } }))
      .then((r) => (r.ok ? r.json() : []))
      .then((clubs: { id: string }[]) => !cancelled && setOrganizer(clubs.some((c) => c.id === clubId)))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, clubId]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    call("GET", user)
      .then((r) => {
        if (cancelled) return;
        if (r.registration !== undefined) setRegistration(r.registration);
        setError(r.error);
      })
      .catch(() => !cancelled && setError(GENERIC_ERROR));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- call only depends on eventId, fixed for this page
  }, [user]);

  async function run(method: "POST" | "PATCH", action?: Action) {
    if (!user) return;
    setBusy(true);
    setError("");
    setConfirmCancel(false);
    try {
      const r = await call(method, user, action);
      if (r.registration !== undefined) setRegistration(r.registration);
      setError(r.error);
    } catch {
      setError(GENERIC_ERROR);
    }
    setBusy(false);
  }

  let content;
  if (user === null) {
    content = (
      <Link href={`/login?next=${encodeURIComponent(`/events/${eventId}`)}`} className={buttonClass}>
        سجّل
      </Link>
    );
  } else if (user === undefined || (registration === undefined && !error)) {
    content = <p className="text-center text-gray-500">جارٍ التحميل…</p>;
  } else if (registration === null) {
    content = (
      <button onClick={() => run("POST")} disabled={busy} className={buttonClass}>
        {busy ? "جارٍ التسجيل…" : "سجّل"}
      </button>
    );
  } else if (registration) {
    const r = registration;
    const ended = r.status === "expired" || r.status === "cancelled";
    content = (
      <div className="space-y-4">
        <p className="text-lg font-bold">{STATUS_TEXT[r.status]}</p>
        {STATUS_NOTE[r.status] && <p className="text-sm text-gray-600">{STATUS_NOTE[r.status]}</p>}

        {!ended && (
          <div>
            <p className="text-sm text-gray-500">الرقم المرجعي</p>
            <p className="font-mono text-lg font-bold" dir="ltr">
              {r.reference}
            </p>
          </div>
        )}
        {r.waitlistPosition && <p>ترتيبك في قائمة الانتظار: {r.waitlistPosition}</p>}
        {r.checkedIn && <p className="rounded-lg bg-green-50 p-3 text-green-800">تم تسجيل حضورك ✓</p>}
        {user && HAS_SEAT.includes(r.status) && !r.checkedIn && (
          <CheckInQr url={`${window.location.origin}/organizer/events/${eventId}/check-in/${user.uid}`} />
        )}

        {r.status === "awaiting_payment" && r.paymentDueAt && r.payment && (
          <div className="space-y-2 rounded-lg bg-amber-50 p-4">
            <p>
              حوّل المبلغ قبل: <strong>{dueFormat.format(new Date(r.paymentDueAt))} بتوقيت لندن</strong>
            </p>
            <p className="text-sm">اكتب الرقم المرجعي في خانة المرجع (Reference) عند التحويل.</p>
            <dl className="space-y-1">
              <div>
                <dt className="inline text-gray-600">اسم صاحب الحساب: </dt>
                <dd className="inline font-medium">{r.payment.accountName}</dd>
              </div>
              <div>
                <dt className="inline text-gray-600">رمز الفرع (Sort code): </dt>
                <dd className="inline font-mono font-medium" dir="ltr">
                  {r.payment.sortCode.replace(/(\d{2})(\d{2})(\d{2})/, "$1-$2-$3")}
                </dd>
              </div>
              <div>
                <dt className="inline text-gray-600">رقم الحساب: </dt>
                <dd className="inline font-mono font-medium" dir="ltr">
                  {r.payment.accountNumber}
                </dd>
              </div>
            </dl>
          </div>
        )}

        {(r.status === "awaiting_payment" || r.status === "cash_pending") && (
          <button onClick={() => run("PATCH", "submitted")} disabled={busy} className={buttonClass}>
            حوّلت المبلغ
          </button>
        )}
        {r.status === "awaiting_payment" && (
          <button onClick={() => run("PATCH", "cash")} disabled={busy} className={secondaryClass}>
            بدفع كاش
          </button>
        )}

        {ended && (
          <button onClick={() => run("POST")} disabled={busy} className={buttonClass}>
            {busy ? "جارٍ التسجيل…" : "سجّل من جديد"}
          </button>
        )}

        {CAN_CANCEL.includes(r.status) &&
          (confirmCancel ? (
            <div className="space-y-2 rounded-lg border border-red-200 p-3">
              <p className="text-center text-sm">متأكد تبي تلغي؟ بيروح مقعدك لغيرك.</p>
              <button onClick={() => run("PATCH", "cancel")} disabled={busy} className={dangerClass}>
                نعم، ألغِ التسجيل
              </button>
              <button onClick={() => setConfirmCancel(false)} disabled={busy} className={secondaryClass}>
                لا، تراجع
              </button>
            </div>
          ) : (
            <button onClick={() => setConfirmCancel(true)} disabled={busy} className={dangerClass}>
              إلغاء التسجيل
            </button>
          ))}
      </div>
    );
  }

  return (
    <section className="mt-6 border-t border-gray-200 pt-6">
      {organizer && (
        <Link
          href={`/organizer/events/${eventId}`}
          className="mb-4 block rounded-lg bg-gray-900 py-3 text-center font-medium text-white hover:bg-gray-700"
        >
          لوحة إدارة الفعالية (للمنظمين)
        </Link>
      )}
      {content}
      {error && (
        <p role="alert" className="mt-4 text-center text-sm text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
