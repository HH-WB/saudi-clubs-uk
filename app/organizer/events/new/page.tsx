"use client";

import { useEffect, useState, type FormEvent, type InputHTMLAttributes } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";

type Club = { id: string; name: string; city: string };

const GENERIC_ERROR = "حدث خطأ، حاول مرة أخرى";
const inputClass =
  "w-full rounded-lg border border-gray-300 px-4 py-3 focus:border-green-600 focus:outline-none";

function Field({
  name,
  label,
  error,
  ...input
}: { name: string; label: string; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="space-y-1">
      <label htmlFor={name} className="block text-sm font-medium">
        {label}
      </label>
      <input
        id={name}
        name={name}
        aria-invalid={!!error}
        aria-describedby={error ? `${name}-error` : undefined}
        className={inputClass}
        {...input}
      />
      {error && (
        <p id={`${name}-error`} className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

/** Digits only, at most 6, shown as 12-34-56 while typing. */
function formatSortCode(input: string) {
  const digits = input.replace(/\D/g, "").slice(0, 6);
  return digits.match(/.{1,2}/g)?.join("-") ?? "";
}

export default function NewEventPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [clubs, setClubs] = useState<Club[] | null>(null);
  const [price, setPrice] = useState("");
  const [sortCode, setSortCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => onAuthStateChanged(auth, setUser), []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/organizer/clubs", {
          headers: { Authorization: `Bearer ${await user.getIdToken()}` },
        });
        if (!res.ok) throw new Error(String(res.status));
        const data: Club[] = await res.json();
        if (!cancelled) setClubs(data);
      } catch {
        if (!cancelled) setError(GENERIC_ERROR);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const free = price.trim() !== "" && Number(price) === 0;

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!user) return;
    // Read the form before any await: React clears e.currentTarget once the handler yields.
    const body = JSON.stringify(Object.fromEntries(new FormData(e.currentTarget)));
    setBusy(true);
    setErrors({});
    setError("");
    try {
      const res = await fetch("/api/events", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${await user.getIdToken()}`,
        },
        body,
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 201) return router.push(`/events/${data.id}`);
      if (data.errors) setErrors(data.errors);
      setError(data.error ?? (data.errors ? "راجع الحقول المظللة" : GENERIC_ERROR));
    } catch {
      setError(GENERIC_ERROR);
    }
    setBusy(false);
  }

  let content;
  if (user === undefined || (user && clubs === null && !error)) {
    content = <p className="text-center text-gray-500">جارٍ التحميل…</p>;
  } else if (!user) {
    content = (
      <p className="text-center">
        يجب{" "}
        <Link href="/login" className="font-medium text-green-700 underline">
          تسجيل الدخول
        </Link>{" "}
        لإنشاء فعالية
      </p>
    );
  } else if (clubs && clubs.length === 0) {
    content = <p className="text-center text-gray-600">لست منظماً في أي نادٍ</p>;
  } else if (clubs) {
    content = (
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div className="space-y-1">
          <label htmlFor="clubId" className="block text-sm font-medium">
            النادي
          </label>
          <select id="clubId" name="clubId" className={inputClass} aria-invalid={!!errors.clubId}>
            {clubs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} – {c.city}
              </option>
            ))}
          </select>
          {errors.clubId && <p className="text-sm text-red-600">{errors.clubId}</p>}
        </div>

        <Field name="title" label="عنوان الفعالية" maxLength={100} required error={errors.title} />

        <div className="space-y-1">
          <label htmlFor="description" className="block text-sm font-medium">
            الوصف
          </label>
          <textarea
            id="description"
            name="description"
            rows={4}
            maxLength={2000}
            required
            aria-invalid={!!errors.description}
            className={inputClass}
          />
          {errors.description && <p className="text-sm text-red-600">{errors.description}</p>}
        </div>

        <Field
          name="startsAt"
          label="التاريخ والوقت (بتوقيت لندن)"
          type="datetime-local"
          dir="ltr"
          required
          error={errors.startsAt}
        />
        <Field name="location" label="الموقع" maxLength={200} required error={errors.location} />
        <Field
          name="capacity"
          label="العدد الأقصى للحضور"
          type="number"
          inputMode="numeric"
          min={1}
          max={1000}
          step={1}
          dir="ltr"
          required
          error={errors.capacity}
        />
        <Field
          name="price"
          label="السعر بالجنيه الإسترليني (0 للفعالية المجانية)"
          type="number"
          inputMode="decimal"
          min={0}
          max={1000}
          step={0.01}
          dir="ltr"
          required
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          error={errors.price}
        />
        {!free && (
          <Field
            name="paymentDeadlineHours"
            label="مهلة الدفع بالساعات"
            type="number"
            inputMode="numeric"
            min={1}
            max={168}
            step={1}
            dir="ltr"
            required
            error={errors.paymentDeadlineHours}
          />
        )}

        {!free && (
          <fieldset className="space-y-4 rounded-lg border border-gray-200 p-4">
            <legend className="px-1 text-sm font-medium">بيانات التحويل البنكي</legend>
            <Field name="accountName" label="اسم صاحب الحساب" maxLength={70} required error={errors.accountName} />
            <Field
              name="sortCode"
              label="رمز الفرع (Sort code)"
              inputMode="numeric"
              autoComplete="off"
              placeholder="12-34-56"
              dir="ltr"
              maxLength={8}
              required
              value={sortCode}
              onChange={(e) => setSortCode(formatSortCode(e.target.value))}
              error={errors.sortCode}
            />
            <Field
              name="accountNumber"
              label="رقم الحساب (8 أرقام)"
              inputMode="numeric"
              autoComplete="off"
              placeholder="12345678"
              dir="ltr"
              maxLength={8}
              required
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, "").slice(0, 8))}
              error={errors.accountNumber}
            />
          </fieldset>
        )}

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg bg-green-700 py-3 font-medium text-white hover:bg-green-600 disabled:opacity-50"
        >
          {busy ? "جارٍ الحفظ…" : "إنشاء الفعالية"}
        </button>
      </form>
    );
  }

  return (
    <main className="flex flex-1 justify-center bg-gray-50 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 text-gray-900 shadow-md">
        <h1 className="mb-6 text-center text-2xl font-bold">فعالية جديدة</h1>
        {content}
        {error && (
          <p role="alert" className="mt-4 text-center text-sm text-red-600">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
