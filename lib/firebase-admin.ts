import "server-only";
import { cert, getApp, getApps, initializeApp } from "firebase-admin/app";
import { getAuth, type DecodedIdToken } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY;

// Names only, never values.
const missing = Object.entries({
  FIREBASE_ADMIN_PROJECT_ID: projectId,
  FIREBASE_ADMIN_CLIENT_EMAIL: clientEmail,
  FIREBASE_ADMIN_PRIVATE_KEY: privateKey,
})
  .filter(([, value]) => !value)
  .map(([name]) => name);
if (missing.length) {
  throw new Error(`Missing Firebase Admin env vars: ${missing.join(", ")}`);
}

// Hosting dashboards may keep pasted quotes and stray whitespace; .env files
// store the key on one line with literal "\n" sequences.
function normalizePrivateKey(raw: string): string {
  let key = raw.trim();
  if (key.length >= 2 && key.startsWith('"') && key.endsWith('"')) {
    key = key.slice(1, -1);
  }
  return key.replace(/\\n/g, "\n");
}

// Reuse the existing app on hot reload instead of initializing a duplicate.
const app = getApps().length
  ? getApp()
  : initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        privateKey: normalizePrivateKey(privateKey!),
      }),
    });

export const adminDb = getFirestore(app);
export const adminAuth = getAuth(app);

/** Verified token from "Authorization: Bearer <Firebase ID token>", or null if missing or invalid. */
export async function tokenFromRequest(request: Request): Promise<DecodedIdToken | null> {
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) return null;
  try {
    return await adminAuth.verifyIdToken(token);
  } catch {
    return null;
  }
}
