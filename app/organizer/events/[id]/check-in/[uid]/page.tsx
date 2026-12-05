"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { authedJson, useUser } from "@/lib/client-auth";

type Status =
  | "confirmed"
  | "awaiting_payment"
  | "payment_submitted"
  | "cash_pending"
  | "paid"
  | "waitlist"
  | "expired"
  | "cancelled";
type Data = {
  event: { id: string; title: string; pricePence: number };
  registration: {
    uid: string;
    reference: string;
    status: Status;
    name: string | null;
    email: string | null;
    checkedInAt: string | null;
  };
};

const UNPAID: Status[] = ["awaiting_payment", "payment_submitted", "cash_pending"];
const NO_SEAT: Partial<Record<Status, string>> = {
  waitlist: "هذا الشخص في قائمة الانتظار، ما عنده مقعد",
  expired: "انتهت مهلة دفعه وأُلغي حجزه",
  cancelled: "تسجيله ملغي",
};
const money = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
const time = new Intl.DateTimeFormat("ar", { timeZone: "Europe/London", timeStyle: "short" });
const btn = "block w-full rounded-lg py-4 text-center text-lg font-bold disabled:opacity-50";

// Opened by scanning a student's QR code with the phone camera.
export default function CheckInPage({ params }: PageProps<"/organizer/events/[id]/check-in/[uid]">) {
  const { id, uid } = use(params);
  const user = useUser();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const url = `/api/organizer/events/${id}/registrations/${uid}`;

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    authedJson<Data>(user, url).then((r) => {
      if (cancelled) return;
      if (r.error) setError(r.error);
      else setData(r.data);
    });
    return () => {
      cancelled = true;
    };
  }, [user, url]);

  async function act(...actions: ("confirm_payment" | "check_in" | "undo_check_in")[]) {
    if (!user) return;
    setBusy(true);
    setError("");
    for (const action of actions) {
      const r = await authedJson(user, url, { method: "PATCH", body: { action } });
      if (r.error) {
        setError(r.error);
        break;
      }
    }
    const fresh = await authedJson<Data>(user, url);
    if (!fresh.error) setData(fresh.data);
    setBusy(false);
  }

  let content;
  if (user === null) {
    content = (
      <p className="text-center">
        سجّل دخول بحساب المنظم:{" "}
        <Link
          href={`/login?next=${encodeURIComponent(`/organizer/events/${id}/check-in/${uid}`)}`}
          className="font-medium text-green-700 underline"
        >
          تسجيل الدخول
        </Link>
      </p>
    );
  } else if (!data) {
    content = <p className={`text-center ${error ? "text-red-600" : "text-gray-500"}`}>{error || "جارٍ التحميل…"}</p>;
  } else {
    const r = data.registration;
    const unpaid = UNPAID.includes(r.status);
    content = (
      <div className="space-y-4 text-center">
        <p className="text-sm text-gray-500">{data.event.title}</p>
        <p className="text-2xl font-bold">{r.name || r.email || "بدون اسم"}</p>
        <p className="font-mono text-lg font-bold" dir="ltr">
          {r.reference}
        </p>

        {r.checkedInAt ? (
          <div className="space-y-3">
            <p className="rounded-xl bg-green-100 p-6 text-2xl font-bold text-green-800">
              ✓ تم تسجيل الحضور
              <span className="block text-base font-normal">الساعة {time.format(new Date(r.checkedInAt))}</span>
            </p>
            <button onClick={() => act("undo_check_in")} disabled={busy} className={`${btn} border border-gray-300 text-base font-medium`}>
              إلغاء الحضور
            </button>
          </div>
        ) : NO_SEAT[r.status] ? (
          <p className="rounded-xl bg-red-100 p-6 text-xl font-bold text-red-800">✗ {NO_SEAT[r.status]}</p>
        ) : unpaid ? (
          <div className="space-y-3">
            <p className="rounded-xl bg-amber-100 p-4 font-bold text-amber-900">
              ما تأكد الدفع{r.status === "payment_submitted" ? " (قال إنه حوّل)" : ""}
              {data.event.pricePence > 0 && (
                <span className="block font-normal" dir="ltr">
                  {money.format(data.event.pricePence / 100)}
                </span>
              )}
            </p>
            <button onClick={() => act("confirm_payment", "check_in")} disabled={busy} className={`${btn} bg-green-700 text-white`}>
              استلمت المبلغ وسجّل حضوره
            </button>
          </div>
        ) : (
          <button onClick={() => act("check_in")} disabled={busy} className={`${btn} bg-green-700 text-white`}>
            تأكيد الحضور
          </button>
        )}

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <Link href={`/organizer/events/${id}`} className="block text-sm text-green-700 underline">
          لوحة الفعالية
        </Link>
      </div>
    );
  }

  return (
    <main className="flex flex-1 justify-center bg-gray-50 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 text-gray-900 shadow-md">
        <h1 className="mb-4 text-center text-lg font-bold">تسجيل الحضور</h1>
        {content}
      </div>
    </main>
  );
}
