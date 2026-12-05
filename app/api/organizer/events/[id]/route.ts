import type { Timestamp } from "firebase-admin/firestore";
import { adminDb, tokenFromRequest } from "@/lib/firebase-admin";
import { DOC_ID } from "@/lib/events";
import { isEventOrganizer } from "@/lib/organizer";
import { readSettle, writeSettle } from "@/lib/registration-store";

const iso = (t: unknown) => (t ? (t as Timestamp).toDate().toISOString() : null);

// One event with all its registrations, for the organizer dashboard.
export async function GET(request: Request, ctx: RouteContext<"/api/organizer/events/[id]">) {
  const uid = (await tokenFromRequest(request))?.uid;
  if (!uid) return Response.json({ error: "يجب تسجيل الدخول" }, { status: 401 });
  const { id } = await ctx.params;
  if (!DOC_ID.test(id)) return Response.json({ error: "الفعالية غير موجودة" }, { status: 404 });
  const eventRef = adminDb.collection("events").doc(id);
  if (!(await isEventOrganizer(uid, eventRef))) {
    return Response.json({ error: "لست منظماً لهذه الفعالية" }, { status: 403 });
  }

  // Settle first so expired unpaid seats and waitlist promotions show up straight away.
  await adminDb.runTransaction(async (tx) => {
    const event = await tx.get(eventRef);
    const reads = await readSettle(tx, eventRef);
    const before: number = event.get("seatsTaken") ?? 0;
    const after = writeSettle(tx, eventRef, event, reads, before, new Date());
    if (after !== before) tx.update(eventRef, { seatsTaken: after });
  });

  const [event, regs] = await Promise.all([eventRef.get(), eventRef.collection("registrations").orderBy("seq").get()]);
  return Response.json({
    event: {
      id,
      title: event.get("title") as string,
      startsAt: iso(event.get("startsAt")),
      location: event.get("location") as string,
      capacity: event.get("capacity") as number,
      seatsTaken: (event.get("seatsTaken") ?? 0) as number,
      pricePence: event.get("pricePence") as number,
    },
    registrations: regs.docs.map((d) => ({
      uid: d.id,
      seq: d.get("seq") as number,
      reference: d.get("reference") as string,
      status: d.get("status") as string,
      name: (d.get("name") ?? null) as string | null,
      email: (d.get("email") ?? null) as string | null,
      createdAt: iso(d.get("createdAt")),
      paymentDueAt: iso(d.get("paymentDueAt")),
      submittedAt: iso(d.get("submittedAt")),
      checkedInAt: iso(d.get("checkedInAt")),
    })),
  });
}
