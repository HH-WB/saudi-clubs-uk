"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { GENERIC_ERROR, authedJson, useUser } from "@/lib/client-auth";

type EventRow = {
  id: string;
  title: string;
  clubName: string;
  startsAt: string;
  capacity: number;
  seatsTaken: number;
  pricePence: number;
  past: boolean;
};
type Data = { clubs: { id: string; name: string }[]; events: EventRow[] };

const dateFormat = new Intl.DateTimeFormat("ar", { timeZone: "Europe/London", dateStyle: "medium", timeStyle: "short" });

export default function OrganizerHome() {
  const user = useUser();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    authedJson<Data>(user, "/api/organizer/events").then((r) => {
      if (cancelled) return;
      if (r.error) setError(r.error);
      else setData(r.data);
    });
    return () => {
      cancelled = true;
    };
  }, [user]);

  let content;
  if (user === null) {
    content = (
      <p className="text-center">
        يجب{" "}
        <Link href="/login?next=/organizer" className="font-medium text-green-700 underline">
          تسجيل الدخول
        </Link>
      </p>
    );
  } else if (error) {
    content = <p className="text-center text-red-600">{error || GENERIC_ERROR}</p>;
  } else if (!data) {
    content = <p className="text-center text-gray-500">جارٍ التحميل…</p>;
  } else if (!data.clubs.length) {
    content = <p className="text-center text-gray-600">لست منظماً في أي نادٍ</p>;
  } else {
    content = (
      <div className="space-y-4">
        <Link
          href="/organizer/events/new"
          className="block w-full rounded-lg bg-green-700 py-3 text-center font-medium text-white hover:bg-green-600"
        >
          + فعالية جديدة
        </Link>
        {data.events.length === 0 && <p className="text-center text-gray-600">ما عندك فعاليات للحين</p>}
        <ul className="space-y-3">
          {data.events.map((e) => {
            const past = e.past;
            return (
              <li key={e.id}>
                <Link
                  href={`/organizer/events/${e.id}`}
                  className={`block rounded-xl border p-4 hover:bg-gray-50 ${past ? "border-gray-200 opacity-70" : "border-gray-300"}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold">{e.title}</p>
                    {past && <span className="shrink-0 rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-600">انتهت</span>}
                  </div>
                  <p className="text-sm text-gray-600">
                    {e.clubName} · {dateFormat.format(new Date(e.startsAt))}
                  </p>
                  <p className="mt-1 text-sm">
                    المقاعد: {e.seatsTaken} / {e.capacity}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  return (
    <main className="flex flex-1 justify-center bg-gray-50 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 text-gray-900 shadow-md">
        <h1 className="mb-6 text-center text-2xl font-bold">لوحة المنظم</h1>
        {content}
      </div>
    </main>
  );
}
