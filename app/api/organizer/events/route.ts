import type { Timestamp } from "firebase-admin/firestore";
import { adminDb, tokenFromRequest } from "@/lib/firebase-admin";
import { organizerClubs } from "@/lib/organizer";

// Events of every club the signed-in user organizes, newest first.
export async function GET(request: Request) {
  const uid = (await tokenFromRequest(request))?.uid;
  if (!uid) return Response.json({ error: "يجب تسجيل الدخول" }, { status: 401 });

  const clubs = await organizerClubs(uid);
  if (!clubs.length) return Response.json({ clubs: [], events: [] });
  const clubName = new Map(clubs.map((c) => [c.id, c.name]));

  // "in" takes up to 30 values; sorting here avoids needing a composite index.
  const snap = await adminDb
    .collection("events")
    .where("clubId", "in", clubs.slice(0, 30).map((c) => c.id))
    .get();
  const now = Date.now();
  const events = snap.docs
    .map((d) => ({
      id: d.id,
      title: d.get("title") as string,
      clubName: clubName.get(d.get("clubId")) ?? "",
      startsAt: (d.get("startsAt") as Timestamp).toDate().toISOString(),
      capacity: d.get("capacity") as number,
      seatsTaken: (d.get("seatsTaken") ?? 0) as number,
      pricePence: d.get("pricePence") as number,
      past: (d.get("startsAt") as Timestamp).toMillis() < now,
    }))
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  return Response.json({ clubs, events });
}
