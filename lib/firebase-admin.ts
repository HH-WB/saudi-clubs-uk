import "server-only";
import { cert, getApp, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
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

// Reuse the existing app on hot reload instead of initializing a duplicate.
const app = getApps().length
  ? getApp()
  : initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        // .env files store the key on one line with literal "\n" sequences.
        privateKey: privateKey!.replace(/\\n/g, "\n"),
      }),
    });

export const adminDb = getFirestore(app);
export const adminAuth = getAuth(app);
