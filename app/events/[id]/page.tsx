import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { Timestamp } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase-admin";
import { DOC_ID } from "@/lib/events";
import RegisterPanel from "./register-panel";

const dateFormat = new Intl.DateTimeFormat("ar", {
  timeZone: "Europe/London",
  dateStyle: "full",
  timeStyle: "short",
});
const priceFormat = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

function seatsText(capacity: number, taken: number) {
  const left = Math.max(0, capacity - taken);
  return left ? `باقي ${left} من ${capacity}` : `مكتملة (${capacity})، التسجيل الحين يدخلك قائمة الانتظار`;
}

export default function EventPage({ params }: PageProps<"/events/[id]">) {
  return (
    <main className="flex flex-1 justify-center bg-gray-50 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 text-gray-900 shadow-md">
        <Suspense fallback={<p className="text-center text-gray-500">جارٍ التحميل…</p>}>
          <EventDetails params={params} />
        </Suspense>
      </div>
    </main>
  );
}

async function EventDetails({ params }: Pick<PageProps<"/events/[id]">, "params">) {
  const { id } = await params;
  await connection(); // live seat count; the Firestore client also uses randomness Next must not prerender
  if (!DOC_ID.test(id)) notFound();
  const event = await adminDb.collection("events").doc(id).get();
  if (!event.exists) notFound();
  const club = await adminDb.collection("clubs").doc(event.get("clubId")).get();

  // Read public fields one by one; the bank details live in a subcollection this page never reads.
  const pricePence: number = event.get("pricePence");
  const rows: [string, string][] = [
    ["النادي", club.get("name") ?? ""],
    ["الموعد", `${dateFormat.format((event.get("startsAt") as Timestamp).toDate())} بتوقيت لندن`],
    ["الموقع", event.get("location")],
    ["السعر", pricePence === 0 ? "مجاناً" : priceFormat.format(pricePence / 100)],
    ["المقاعد", seatsText(event.get("capacity"), event.get("seatsTaken") ?? 0)],
  ];

  return (
    <article className="space-y-4">
      <h1 className="text-2xl font-bold">{event.get("title")}</h1>
      <dl className="space-y-3">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-gray-500">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <RegisterPanel eventId={id} clubId={event.get("clubId")} />
    </article>
  );
}
