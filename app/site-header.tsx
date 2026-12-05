"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { authedJson, useUser } from "@/lib/client-auth";

export default function SiteHeader() {
  const user = useUser();
  const [organizer, setOrganizer] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    authedJson<unknown[]>(user, "/api/organizer/clubs").then((r) => {
      if (!cancelled) setOrganizer(!r.error && Array.isArray(r.data) && r.data.length > 0);
    });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const link = "rounded-lg px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100";
  return (
    <header className="border-b border-gray-200 bg-white">
      <nav className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-4 py-3">
        <Link href="/" className="font-bold text-green-800">
          أندية السعوديين في بريطانيا
        </Link>
        <div className="flex items-center gap-1">
          {user && organizer && (
            <Link href="/organizer" className={link}>
              لوحة المنظم
            </Link>
          )}
          {user !== undefined && (
            <Link href="/login" className={link}>
              {user ? "حسابي" : "دخول"}
            </Link>
          )}
        </div>
      </nav>
    </header>
  );
}
