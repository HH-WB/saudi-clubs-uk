import { FieldValue } from "firebase-admin/firestore";
import { adminDb, tokenFromRequest } from "@/lib/firebase-admin";
import { validateEvent } from "@/lib/events";
import { randomRefPrefix } from "@/lib/registrations";

export async function POST(request: Request) {
  const uid = (await tokenFromRequest(request))?.uid;
  if (!uid) return Response.json({ error: "يجب تسجيل الدخول" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const result = validateEvent(body);
  if (!result.ok) return Response.json({ errors: result.errors }, { status: 400 });
  const { payment, ...event } = result.value;

  const club = await adminDb.collection("clubs").doc(event.clubId).get();
  const organizers: unknown = club.get("organizerUids");
  if (!club.exists || !Array.isArray(organizers) || !organizers.includes(uid)) {
    return Response.json({ error: "لست منظماً لهذا النادي" }, { status: 403 });
  }

  const ref = adminDb.collection("events").doc();
  const batch = adminDb.batch();
  batch.create(ref, {
    ...event,
    createdBy: uid,
    createdAt: FieldValue.serverTimestamp(),
    status: "open",
    refPrefix: randomRefPrefix(),
  });
  // Bank details live only in the private subcollection, and only for paid events.
  if (payment) batch.create(ref.collection("private").doc("payment"), payment);
  await batch.commit();

  return Response.json({ id: ref.id }, { status: 201 });
}
