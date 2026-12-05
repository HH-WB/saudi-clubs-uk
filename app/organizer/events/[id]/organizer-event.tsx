"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { User } from "firebase/auth";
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
type Action = "confirm_payment" | "reject_payment" | "cancel" | "check_in" | "undo_check_in";
type Reg = {
  uid: string;
  seq: number;
  reference: string;
  status: Status;
  name: string | null;
  email: string | null;
  createdAt: string | null;
  paymentDueAt: string | null;
  submittedAt: string | null;
  checkedInAt: string | null;
};
type Data = {
  event: { id: string; title: string; startsAt: string; location: string; capacity: number; seatsTaken: number; pricePence: number };
  registrations: Reg[];
};

const STATUS_LABEL: Record<Status, string> = {
  confirmed: "مؤكد",
  awaiting_payment: "بانتظار الدفع",
  payment_submitted: "قال حوّلت",
  cash_pending: "كاش",
  paid: "مدفوع",
  waitlist: "انتظار",
  expired: "انتهت المهلة",
  cancelled: "ملغي",
};
const STATUS_COLOR: Record<Status, string> = {
  confirmed: "bg-green-100 text-green-800",
  paid: "bg-green-100 text-green-800",
  awaiting_payment: "bg-amber-100 text-amber-800",
  payment_submitted: "bg-blue-100 text-blue-800",
  cash_pending: "bg-blue-100 text-blue-800",
  waitlist: "bg-gray-100 text-gray-700",
  expired: "bg-gray-100 text-gray-500",
  cancelled: "bg-gray-100 text-gray-500",
};

const FILTERS: { key: string; label: string; match: (r: Reg) => boolean }[] = [
  { key: "action", label: "يحتاج إجراء", match: (r) => r.status === "payment_submitted" || r.status === "cash_pending" },
  { key: "seated", label: "مقاعد مؤكدة", match: (r) => r.status === "confirmed" || r.status === "paid" },
  { key: "awaiting", label: "بانتظار الدفع", match: (r) => r.status === "awaiting_payment" },
  { key: "waitlist", label: "الانتظار", match: (r) => r.status === "waitlist" },
  { key: "ended", label: "ملغي ومنتهي", match: (r) => r.status === "cancelled" || r.status === "expired" },
  { key: "all", label: "الكل", match: () => true },
];

const dateFormat = new Intl.DateTimeFormat("ar", { timeZone: "Europe/London", dateStyle: "medium", timeStyle: "short" });
const money = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
const fmt = (iso: string | null) => (iso ? dateFormat.format(new Date(iso)) : "");

const btn = "rounded-lg px-3 py-2 text-sm font-medium disabled:opacity-50";
const primary = `${btn} bg-green-700 text-white hover:bg-green-600`;
const secondary = `${btn} border border-gray-300 text-gray-800 hover:bg-gray-50`;
const danger = `${btn} text-red-700 hover:bg-red-50`;

export default function OrganizerEvent({ id }: { id: string }) {
  const user = useUser();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("action");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(
    async (u: User) => {
      const r = await authedJson<Data>(u, `/api/organizer/events/${id}`);
      if (r.error) setError(r.error);
      else setData(r.data);
    },
    [id],
  );

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    authedJson<Data>(user, `/api/organizer/events/${id}`).then((r) => {
      if (cancelled) return;
      if (r.error) setError(r.error);
      else setData(r.data);
    });
    return () => {
      cancelled = true;
    };
  }, [user, id]);

  async function act(reg: Reg, action: Action) {
    if (!user) return;
    setBusy(reg.uid);
    setConfirmCancel(null);
    const r = await authedJson(user, `/api/organizer/events/${id}/registrations/${reg.uid}`, {
      method: "PATCH",
      body: { action },
    });
    setError(r.error);
    await load(user);
    setBusy(null);
  }

  async function draftAnnouncement() {
    if (!user) return;
    setDrafting(true);
    setCopied(false);
    setError("");
    const r = await authedJson<{ text: string }>(user, `/api/organizer/events/${id}/announcement`, { method: "POST" });
    if (r.error) setError(r.error);
    else setAnnouncement(r.data.text);
    setDrafting(false);
  }

  async function copyAnnouncement() {
    try {
      await navigator.clipboard.writeText(announcement);
      setCopied(true);
    } catch {
      setError("ما قدرت أنسخ، انسخه يدوي من المربع");
    }
  }

  if (user === null) {
    return (
      <Shell>
        <p className="text-center">
          يجب{" "}
          <Link href={`/login?next=/organizer/events/${id}`} className="font-medium text-green-700 underline">
            تسجيل الدخول
          </Link>
        </p>
      </Shell>
    );
  }
  if (!data) {
    return (
      <Shell>
        <p className={`text-center ${error ? "text-red-600" : "text-gray-500"}`}>{error || "جارٍ التحميل…"}</p>
      </Shell>
    );
  }

  const { event, registrations } = data;
  const count = (...s: Status[]) => registrations.filter((r) => s.includes(r.status)).length;
  const paid = count("paid");
  const pendingMoney = count("payment_submitted", "cash_pending", "awaiting_payment");
  const attended = registrations.filter((r) => r.checkedInAt).length;
  const q = query.trim().toLowerCase();
  const active = FILTERS.find((f) => f.key === filter) ?? FILTERS[0];
  const shown = registrations.filter(
    (r) =>
      (q
        ? [r.reference, r.name ?? "", r.email ?? ""].some((v) => v.toLowerCase().includes(q))
        : active.match(r)),
  );

  const stats: [string, string][] = [
    ["المقاعد", `${event.seatsTaken} / ${event.capacity}`],
    ["الانتظار", String(count("waitlist"))],
    ["حضروا", String(attended)],
    ...(event.pricePence > 0
      ? ([
          ["المحصّل", money.format((paid * event.pricePence) / 100)],
          ["لم يُستلم بعد", money.format((pendingMoney * event.pricePence) / 100)],
          ["يحتاج تأكيد", String(count("payment_submitted", "cash_pending"))],
        ] as [string, string][])
      : []),
  ];

  return (
    <Shell>
      <div className="space-y-5">
        <div>
          <Link href="/organizer" className="text-sm text-green-700 underline">
            ← كل الفعاليات
          </Link>
          <h1 className="mt-2 text-2xl font-bold">{event.title}</h1>
          <p className="text-sm text-gray-600">
            {fmt(event.startsAt)} بتوقيت لندن · {event.location}
          </p>
          <Link href={`/events/${event.id}`} className="text-sm text-green-700 underline">
            صفحة الفعالية العامة (رابط التسجيل)
          </Link>
        </div>

        <dl className="grid grid-cols-3 gap-2">
          {stats.map(([label, value]) => (
            <div key={label} className="rounded-lg bg-gray-50 p-3 text-center">
              <dt className="text-xs text-gray-500">{label}</dt>
              <dd className="font-bold" dir="ltr">
                {value}
              </dd>
            </div>
          ))}
        </dl>

        <div className="space-y-2 rounded-xl border border-gray-200 p-4">
          <button onClick={draftAnnouncement} disabled={drafting} className={`${secondary} w-full`}>
            {drafting ? "جارٍ الكتابة…" : announcement ? "✨ اكتب إعلان ثاني" : "✨ اكتب إعلان واتساب بالذكاء الاصطناعي"}
          </button>
          {announcement && (
            <>
              <textarea
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
                rows={10}
                className="w-full rounded-lg border border-gray-300 p-3 text-sm focus:border-green-600 focus:outline-none"
              />
              <p className="text-xs text-gray-500">راجع النص وعدّل عليه قبل ما تنشره.</p>
              <button onClick={copyAnnouncement} className={`${primary} w-full`}>
                {copied ? "تم النسخ ✓" : "انسخ الإعلان"}
              </button>
            </>
          )}
        </div>

        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ابحث بالرقم المرجعي أو الاسم أو الإيميل"
          className="w-full rounded-lg border border-gray-300 px-4 py-3 focus:border-green-600 focus:outline-none"
        />
        {!q && (
          <div className="flex flex-wrap gap-2">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className={`rounded-full px-3 py-1 text-sm ${f.key === filter ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-700"}`}
              >
                {f.label} ({registrations.filter(f.match).length})
              </button>
            ))}
          </div>
        )}

        {error && (
          <p role="alert" className="text-center text-sm text-red-600">
            {error}
          </p>
        )}

        {shown.length === 0 && <p className="text-center text-gray-500">ما فيه أحد هنا</p>}
        <ul className="space-y-3">
          {shown.map((r) => (
            <li key={r.uid} className="space-y-2 rounded-xl border border-gray-200 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-medium">{r.name || r.email || "بدون اسم"}</p>
                  {r.name && r.email && (
                    <p className="truncate text-sm text-gray-500" dir="ltr">
                      {r.email}
                    </p>
                  )}
                </div>
                <span className={`shrink-0 rounded px-2 py-0.5 text-xs ${STATUS_COLOR[r.status]}`}>{STATUS_LABEL[r.status]}</span>
              </div>
              <p className="text-sm text-gray-600">
                <span className="font-mono font-bold text-gray-900" dir="ltr">
                  {r.reference}
                </span>{" "}
                · ترتيب التسجيل #{r.seq} · {fmt(r.createdAt)}
              </p>
              {r.status === "awaiting_payment" && r.paymentDueAt && (
                <p className="text-sm text-amber-700">المهلة تنتهي: {fmt(r.paymentDueAt)}</p>
              )}
              {r.submittedAt && <p className="text-sm text-blue-700">قال حوّلت: {fmt(r.submittedAt)}</p>}
              {r.checkedInAt && <p className="text-sm text-green-700">حضر ✓ {fmt(r.checkedInAt)}</p>}

              <div className="flex flex-wrap gap-2">
                {r.status === "payment_submitted" && (
                  <>
                    <button disabled={busy === r.uid} onClick={() => act(r, "confirm_payment")} className={primary}>
                      وصل التحويل ✓
                    </button>
                    <button disabled={busy === r.uid} onClick={() => act(r, "reject_payment")} className={secondary}>
                      ما وصل
                    </button>
                  </>
                )}
                {(r.status === "cash_pending" || r.status === "awaiting_payment") && (
                  <button disabled={busy === r.uid} onClick={() => act(r, "confirm_payment")} className={primary}>
                    استلمت المبلغ ✓
                  </button>
                )}
                {(r.status === "confirmed" || r.status === "paid") &&
                  (r.checkedInAt ? (
                    <button disabled={busy === r.uid} onClick={() => act(r, "undo_check_in")} className={secondary}>
                      إلغاء الحضور
                    </button>
                  ) : (
                    <button disabled={busy === r.uid} onClick={() => act(r, "check_in")} className={primary}>
                      سجّل حضور
                    </button>
                  ))}
                {r.status !== "cancelled" &&
                  r.status !== "expired" &&
                  (confirmCancel === r.uid ? (
                    <>
                      <button disabled={busy === r.uid} onClick={() => act(r, "cancel")} className={danger}>
                        تأكيد الإلغاء
                      </button>
                      <button onClick={() => setConfirmCancel(null)} className={secondary}>
                        تراجع
                      </button>
                    </>
                  ) : (
                    <button disabled={busy === r.uid} onClick={() => setConfirmCancel(r.uid)} className={danger}>
                      إلغاء التسجيل
                    </button>
                  ))}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex flex-1 justify-center bg-gray-50 p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-white p-6 text-gray-900 shadow-md">{children}</div>
    </main>
  );
}
