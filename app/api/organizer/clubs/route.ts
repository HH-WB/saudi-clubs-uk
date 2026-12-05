import { adminDb, tokenFromRequest } from "@/lib/firebase-admin";

// Clubs the signed-in user organizes, for the new-event form.
export async function GET(request: Request) {
  const uid = (await tokenFromRequest(request))?.uid;
  if (!uid) return Response.json({ error: "يجب تسجيل الدخول" }, { status: 401 });

  const snap = await adminDb.collection("clubs").where("organizerUids", "array-contains", uid).get();
  return Response.json(snap.docs.map((d) => ({ id: d.id, name: d.get("name"), city: d.get("city") })));
}
