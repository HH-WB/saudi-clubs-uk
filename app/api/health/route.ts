// Temporary: remove once Firebase Admin is confirmed working.
import { connection } from "next/server";

export async function GET() {
  await connection(); // run at request time, never prerendered at build
  // Temporary: shows which Node actually runs the function and whether require(esm) is on.
  const runtime = { node: process.version, requireModule: process.features.require_module };
  try {
    // Imported here so a missing env var comes back as JSON instead of failing the build.
    const { adminDb } = await import("@/lib/firebase-admin");
    await adminDb.listCollections();
    return Response.json({ ok: true, runtime });
  } catch (e) {
    const error = e instanceof Error ? e.message : "Unknown error";
    return Response.json({ ok: false, error, runtime }, { status: 500 });
  }
}
