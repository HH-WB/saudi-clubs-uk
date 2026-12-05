"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";

export const GENERIC_ERROR = "حدث خطأ، حاول مرة أخرى";

/** undefined while Firebase checks the session, then the user or null. */
export function useUser() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  return user;
}

/** JSON request with the user's Firebase ID token. Never throws for HTTP errors; returns the Arabic error text. */
export async function authedJson<T>(user: User, url: string, init: { method?: string; body?: unknown } = {}) {
  try {
    const res = await fetch(url, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${await user.getIdToken()}`,
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { data: data as T, error: res.ok ? "" : ((data.error as string | undefined) ?? GENERIC_ERROR) };
  } catch {
    return { data: {} as T, error: GENERIC_ERROR };
  }
}
