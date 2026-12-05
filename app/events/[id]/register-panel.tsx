"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";

type Registration = {
  status: "confirmed" | "awaiting_payment" | "waitlist";
  reference: string;
  waitlistPosition?: number;
  paymentDueAt?: string;
  payment?: { accountName: string; sortCode: string; accountNumber: string } | null;
};

const GENERIC_ERROR = "حدث خطأ، حاول مرة أخرى";
const STATUS_TEXT: Record<Registration["status"], string> = {
  confirmed: "تم تأكيد تسجيلك",
  awaiting_payment: "مقعدك محجوز بانتظار الدفع",
  waitlist: "أنت في قائمة الانتظار",
};
const dueFormat = new Intl.DateTimeFormat("ar", {
  timeZone: "Europe/London",
  dateStyle: "full",
  timeStyle: "short",
});

const buttonClass =
  "block w-full rounded-lg bg-green-700 py-3 text-center font-medium text-white hover:bg-green-600 disabled:opacity-50";

export default function RegisterPanel({ eventId }: { eventId: string }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  // undefined = still loading; null = not registered.
  const [registration, setRegistration] = useState<Registration | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function call(method: "GET" | "POST", u: User) {
    const res = await fetch(`/api/events/${eventId}/registration`, {
      method,
      headers: { Authorization: `Bearer ${await u.getIdToken()}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? GENERIC_ERROR);
    return data.registration as Registration | null;
  }

  useEffect(() => onAuthStateChanged(auth, setUser), []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    call("GET", user)
      .then((r) => !cancelled && setRegistration(r))
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- call only depends on eventId, fixed for this page
  }, [user]);

  async function register() {
    if (!user) return;
    setBusy(true);
    setError("");
    try {
      setRegistration(await call("POST", user));
    } catch (e) {
      setError(e instanceof Error ? e.message : GENERIC_ERROR);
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
      <button onClick={register} disabled={busy} className={buttonClass}>
        {busy ? "جارٍ التسجيل…" : "سجّل"}
      </button>
    );
  } else if (registration) {
    const r = registration;
    content = (
      <div className="space-y-3">
        <p className="text-lg font-bold">{STATUS_TEXT[r.status]}</p>
        <div>
          <p className="text-sm text-gray-500">الرقم المرجعي</p>
          <p className="font-mono text-lg font-bold" dir="ltr">
            {r.reference}
          </p>
        </div>
        {r.waitlistPosition && <p>ترتيبك في قائمة الانتظار: {r.waitlistPosition}</p>}
        {r.status === "awaiting_payment" && r.paymentDueAt && r.payment && (
          <div className="space-y-2 rounded-lg bg-amber-50 p-4">
            <p>
              حوّل المبلغ قبل: <strong>{dueFormat.format(new Date(r.paymentDueAt))} بتوقيت لندن</strong>
            </p>
            <p className="text-sm">اكتب الرقم المرجعي في خانة المرجع عند التحويل.</p>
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
      </div>
    );
  }

  return (
    <section className="mt-6 border-t border-gray-200 pt-6">
      {content}
      {error && (
        <p role="alert" className="mt-4 text-center text-sm text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
