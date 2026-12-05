import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase-admin";

const dateFormat = new Intl.DateTimeFormat("ar", { timeZone: "Europe/London", dateStyle: "full", timeStyle: "short" });
const money = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-8 p-4">
      <section className="space-y-3 rounded-2xl bg-green-800 p-6 text-white">
        <h1 className="text-2xl font-bold sm:text-3xl">فعاليات الأندية السعودية في بريطانيا</h1>
        <p className="text-green-50">
          سجّل بضغطة وحدة. المقاعد بالترتيب حسب وقت التسجيل، وإذا اكتملت تدخل قائمة الانتظار وتنتقل تلقائياً أول ما ينفتح مقعد.
        </p>
      </section>
      <section className="space-y-4">
        <h2 className="text-xl font-bold">الفعاليات القادمة</h2>
        <Suspense fallback={<p className="text-gray-500">جارٍ التحميل…</p>}>
          <UpcomingEvents />
        </Suspense>
      </section>
    </main>
  );
}

async function UpcomingEvents() {
  await connection(); // always fresh: seats change every minute
  const snap = await adminDb
    .collection("events")
    .where("startsAt", ">", Timestamp.now())
    .orderBy("startsAt")
    .limit(50)
    .get();
  const events = snap.docs.filter((d) => d.get("status") === "open");
  if (!events.length) return <p className="text-gray-600">ما فيه فعاليات قادمة حالياً.</p>;

  const clubIds = [...new Set(events.map((d) => d.get("clubId") as string))];
  const clubs = await adminDb.getAll(...clubIds.map((id) => adminDb.collection("clubs").doc(id)));
  const clubName = new Map(clubs.map((c) => [c.id, (c.get("name") as string) ?? ""]));

  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {events.map((d) => {
        const left = Math.max(0, (d.get("capacity") as number) - ((d.get("seatsTaken") as number) ?? 0));
        const price = d.get("pricePence") as number;
        return (
          <li key={d.id}>
            <Link
              href={`/events/${d.id}`}
              className="block h-full space-y-1 rounded-xl border border-gray-200 bg-white p-4 shadow-sm hover:border-green-600"
            >
              <p className="text-sm text-gray-500">{clubName.get(d.get("clubId"))}</p>
              <p className="text-lg font-bold">{d.get("title")}</p>
              <p className="text-sm text-gray-700">{dateFormat.format((d.get("startsAt") as Timestamp).toDate())}</p>
              <div className="flex items-center justify-between pt-2 text-sm">
                <span className="font-medium">{price === 0 ? "مجاناً" : money.format(price / 100)}</span>
                <span className={left ? "text-green-700" : "text-amber-700"}>
                  {left ? `باقي ${left} مقعد` : "مكتملة، سجّل في الانتظار"}
                </span>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
