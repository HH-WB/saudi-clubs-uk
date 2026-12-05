"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  GoogleAuthProvider,
  isSignInWithEmailLink,
  onAuthStateChanged,
  sendSignInLinkToEmail,
  signInWithEmailLink,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { useRouter } from "next/navigation";
import { auth } from "@/lib/firebase";

const EMAIL_KEY = "emailForSignIn";

const ERRORS: Record<string, string> = {
  "auth/invalid-email": "الإيميل غير صحيح",
  "auth/invalid-action-code": "رابط الدخول غير صالح أو مستخدم من قبل",
  "auth/expired-action-code": "انتهت صلاحية رابط الدخول",
  "auth/popup-closed-by-user": "أُغلقت نافذة الدخول قبل الإكمال",
  "auth/popup-blocked": "المتصفح منع نافذة الدخول، اسمح بالنوافذ المنبثقة",
  "auth/network-request-failed": "تعذّر الاتصال، تأكد من الإنترنت",
  "auth/too-many-requests": "محاولات كثيرة، حاول بعد قليل",
};

function arabicError(e: unknown) {
  const code = (e as { code?: string })?.code ?? "";
  return ERRORS[code] ?? "حدث خطأ، حاول مرة أخرى";
}

// Only same-site paths, so a crafted login link cannot redirect to another site.
function safeNext(): string | null {
  const next = new URLSearchParams(window.location.search).get("next");
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : null;
}

export default function LoginPage() {
  const router = useRouter();
  // Read once on load: the email-link flow later strips the query string.
  const next = useRef<string | null>(null);
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [email, setEmail] = useState("");
  const [needEmail, setNeedEmail] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // StrictMode runs effects twice in dev; the link code is single-use.
  const linkHandled = useRef(false);

  async function completeLink(addr: string) {
    setBusy(true);
    setError("");
    try {
      await signInWithEmailLink(auth, addr, window.location.href);
      localStorage.removeItem(EMAIL_KEY);
      setNeedEmail(false);
      window.history.replaceState(null, "", window.location.pathname);
    } catch (e) {
      setError(arabicError(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    next.current = safeNext();
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (u && next.current) router.replace(next.current);
    });
    if (!linkHandled.current && isSignInWithEmailLink(auth, window.location.href)) {
      linkHandled.current = true;
      // Deferred so state updates happen after the effect, not inside it.
      queueMicrotask(() => {
        const stored = localStorage.getItem(EMAIL_KEY);
        if (stored) completeLink(stored);
        else setNeedEmail(true);
      });
    }
    return unsub;
  }, [router]);

  async function google() {
    setError("");
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (e) {
      setError(arabicError(e));
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const addr = email.trim();
    if (needEmail) return completeLink(addr);
    setBusy(true);
    setError("");
    try {
      await sendSignInLinkToEmail(auth, addr, {
        url: window.location.origin + "/login" + (next.current ? `?next=${encodeURIComponent(next.current)}` : ""),
        handleCodeInApp: true,
      });
      localStorage.setItem(EMAIL_KEY, addr);
      setSent(true);
    } catch (e) {
      setError(arabicError(e));
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setError("");
    try {
      await signOut(auth);
    } catch (e) {
      setError(arabicError(e));
    }
  }

  return (
    <main className="flex flex-1 items-center justify-center bg-gray-50 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-gray-900 shadow-md">
        <h1 className="mb-6 text-center text-2xl font-bold">تسجيل الدخول</h1>

        {user === undefined ? (
          <p className="text-center text-gray-500">جارٍ التحميل…</p>
        ) : user ? (
          <div className="space-y-4 text-center">
            <p className="break-all">مسجّل دخول كـ {user.email}</p>
            <button
              onClick={logout}
              className="w-full rounded-lg bg-gray-800 py-3 font-medium text-white hover:bg-gray-700"
            >
              تسجيل الخروج
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {!needEmail && (
              <>
                <button
                  onClick={google}
                  className="w-full rounded-lg border border-gray-300 py-3 font-medium hover:bg-gray-50"
                >
                  الدخول بحساب قوقل
                </button>
                <div className="text-center text-sm text-gray-500">أو</div>
              </>
            )}

            {sent ? (
              <p className="rounded-lg bg-green-50 p-3 text-center text-green-700">
                أرسلنا لك رابط الدخول على إيميلك
              </p>
            ) : (
              <form onSubmit={onSubmit} className="space-y-3">
                {needEmail && (
                  <p className="text-sm text-gray-600">
                    اكتب إيميلك لإكمال الدخول من الرابط
                  </p>
                )}
                <label htmlFor="email" className="sr-only">
                  الإيميل
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  dir="ltr"
                  autoComplete="email"
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-4 py-3 focus:border-green-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-lg bg-green-700 py-3 font-medium text-white hover:bg-green-600 disabled:opacity-50"
                >
                  {needEmail ? "أكمل الدخول" : "أرسل لي رابط الدخول"}
                </button>
              </form>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="mt-4 text-center text-sm text-red-600">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
