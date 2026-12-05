import "server-only";
import type { DocumentReference } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase-admin";
import { DOC_ID } from "@/lib/events";

/** True if `uid` is an organizer of the club that runs `eventRef`'s event. Unknown events and clubs are false. */
export async function isEventOrganizer(uid: string, eventRef: DocumentReference): Promise<boolean> {
  const event = await eventRef.get();
  const clubId = event.get("clubId");
  if (!event.exists || typeof clubId !== "string" || !DOC_ID.test(clubId)) return false;
  const club = await adminDb.collection("clubs").doc(clubId).get();
  const organizers: unknown = club.get("organizerUids");
  return club.exists && Array.isArray(organizers) && organizers.includes(uid);
}

/** Clubs the user organizes, as { id, name }. */
export async function organizerClubs(uid: string) {
  const snap = await adminDb.collection("clubs").where("organizerUids", "array-contains", uid).get();
  return snap.docs.map((d) => ({ id: d.id, name: (d.get("name") as string) ?? "" }));
}
