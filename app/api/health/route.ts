// Temporary: remove once Firebase Admin is confirmed working.
import { connection } from "next/server";

export async function GET() {
  await connection(); // run at request time, never prerendered at build
  try {
    // Imported here so a missing env var comes back as JSON instead of failing the build.
    const { adminDb } = await import("@/lib/firebase-admin");
    await adminDb.listCollections();
    return Response.json({ ok: true });
  } catch (e) {
    const error = e instanceof Error ? e.message : "Unknown error";
    return Response.json({ ok: false, error }, { status: 500 });
  }
}
