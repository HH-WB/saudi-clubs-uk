// Temporary: remove once Firebase Admin is confirmed working.
import { createHash } from "node:crypto";
import { connection } from "next/server";

export async function GET() {
  await connection(); // run at request time, never prerendered at build
  // Temporary: shows which Node actually runs the function and whether require(esm) is on.
  const runtime = { node: process.version, requireModule: process.features.require_module };
  // Temporary: identifies which credential is deployed. Only a hash prefix of the key, never the key.
  let credential: Record<string, unknown> | undefined;
  try {
    // Imported here so a missing env var comes back as JSON instead of failing the build.
    const { adminDb, normalizePrivateKey } = await import("@/lib/firebase-admin");
    const key = normalizePrivateKey(process.env.FIREBASE_ADMIN_PRIVATE_KEY ?? "");
    credential = {
      clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL,
      projectId: process.env.FIREBASE_ADMIN_PROJECT_ID,
      keyFingerprint: createHash("sha256").update(key).digest("hex").slice(0, 12),
      keyLength: key.length,
    };
    await adminDb.listCollections();
    return Response.json({ ok: true, runtime, credential });
  } catch (e) {
    const error = e instanceof Error ? e.message : "Unknown error";
    return Response.json({ ok: false, error, runtime, credential }, { status: 500 });
  }
}
