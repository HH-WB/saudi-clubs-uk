# Saudi Clubs UK: event registration for Saudi student clubs

**Live:** https://saudi-clubs-uk.vercel.app

A web platform that lets Saudi student clubs in the UK run events without the WhatsApp chaos: fair first-come seats, an automatic waitlist, clear bank-transfer tracking, QR check-in at the door, and AI-drafted announcements.

> منصة تسجيل فعاليات للأندية الطلابية السعودية في بريطانيا: مقاعد بالأسبقية، قائمة انتظار تلقائية، متابعة الدفع، وتسجيل حضور بالـ QR.

## The problem

I was Head of Sports Activities at the Saudi Club in Leicester (2024 to 2026). Every event ran through WhatsApp, which caused the same problems each time:

- **Who registered first?** Messages arrive at once, so people argued over the last seats.
- **Who paid?** Students transferred money to the organizer's personal account, and matching transfers to names was manual.
- **Who came?** There was no reliable attendance record.

This project solves exactly those three problems.

## Features

**For students**
- Sign in with Google or a passwordless email link (no passwords stored).
- Register in one tap. Seats go strictly in server order; when an event is full you join the waitlist and see your position.
- Each registration gets a short bank reference (for example `K7P-0007`) to put in the transfer, plus the bank details and a payment deadline in London time.
- "I transferred", "I'll pay cash" and cancel buttons.
- A QR code to show at the door.

**For organizers**
- Create free or paid events (London time zone, price in GBP, payment deadline).
- A dashboard with seats, waitlist, attendance, money collected and money outstanding.
- Search by bank reference to match a bank statement in seconds; confirm or reject transfers; record cash.
- QR check-in: scan the student's code with the phone camera, which opens a check-in page with one big button.
- One-click WhatsApp announcement in Arabic, drafted by Gemini from the event details only.

**Automatic rules**
- An unpaid seat expires at its deadline, and the next person on the waitlist is promoted in order.
- A student who cancels or expires can register again at the back of the queue.

## Tech stack

| Layer | Choice |
| --- | --- |
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 |
| Auth | Firebase Authentication (Google and email link) |
| Database | Cloud Firestore, accessed only from the server with the Firebase Admin SDK |
| Hosting | Vercel, auto-deployed from GitHub |
| AI | Gemini API (Interactions API over plain `fetch`, no SDK) |
| QR | `qrcode-generator` (no dependencies) |
| Tests | Node's built-in test runner on the pure business logic |

## Engineering decisions

**The browser never talks to Firestore.** Every read and write goes through Next.js route handlers that verify the Firebase ID token and the user's role. Firestore security rules stay deny-all, so a leaked client config cannot touch data.

**Fairness is enforced by transactions, not by the UI.** Each registration runs in a Firestore transaction that reads and writes the event document. Firestore serializes those transactions, so:
- the registration order (`seq`) is the commit order,
- seat counters are never stale, and two people can never take the last seat,
- the registration document ID is the user's UID, so nobody can register twice.

**No scheduler needed for deadlines.** Instead of a cron job, every request that touches an event first "settles" it inside the same transaction: expired unpaid seats are released and the waitlist is promoted in order. The rules for this live in one pure function (`planSettle`) with unit tests.

**Bank details are isolated.** They are stored in a private subcollection and are returned only to a student whose own seat is awaiting payment. They never appear on the public page and are never sent to the AI.

**Money in integer pence.** Prices are parsed from text without floating-point maths, so rounding can never go wrong.

**Time zones.** Organizers type times in London time; the server converts them to UTC and handles both daylight-saving changes (a skipped March time is rejected, a repeated October time resolves to the earlier one).

**Reference codes that are easy to type.** Each event gets a random 3-character prefix from an alphabet without look-alike characters (no O/0, I/1/L).

## A production bug worth telling

The Admin SDK worked locally but failed on Vercel with `ERR_REQUIRE_ESM`. I first assumed the Node version and pinned Node 24, but the error stayed. A temporary health endpoint that reported `process.version` and `process.features.require_module` showed the real cause: Vercel ran Node 24 with `require(esm)` turned off, and `firebase-admin` 14 depends on an ESM-only `jose`. Pinning `firebase-admin` to 13.x (whose dependency chain ships CommonJS) fixed it. A second issue, an `UNAUTHENTICATED` error, was found by comparing a SHA-256 fingerprint of the private key locally and on Vercel, without ever printing the key, which showed the dashboard held a different key.

Lesson: when two guesses fail, measure instead of guessing a third time.

## Project structure

```
app/
  page.tsx                         Upcoming events
  login/                           Google and email-link sign-in
  events/[id]/                     Public event page and registration panel
  organizer/                       Organizer dashboard, event creation, QR check-in
  api/events/                      Create event, register, student actions
  api/organizer/                   Organizer data and actions, AI announcement
lib/
  events.ts                        Validation, London time, pence (pure, tested)
  registrations.ts                 Status rules, settle planning (pure, tested)
  registration-store.ts            Firestore transaction helpers
  firebase-admin.ts / firebase.ts  Server and client Firebase setup
  gemini.ts                        Gemini API call
```

## Running locally

Requirements: Node.js 24+, a Firebase project (Authentication with Google and email link, Firestore), and a Gemini API key.

```bash
npm install
npm run dev
```

Create `.env.local` with:

```
NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=
FIREBASE_ADMIN_PROJECT_ID=
FIREBASE_ADMIN_CLIENT_EMAIL=
FIREBASE_ADMIN_PRIVATE_KEY=
GEMINI_API_KEY=
```

Organizers are listed per club in Firestore: `clubs/{clubId}.organizerUids` (array of Firebase Auth UIDs).

Run the tests:

```bash
node --test lib/*.test.ts
```

## Roadmap

- Email the student when they are promoted from the waitlist (in progress).
- Privacy page for UK GDPR.
- Edit and cancel events; invite organizers from the app.
- Pilot with the Saudi Club in Leicester, then other UK clubs.
- An AI assistant for newly arrived students, answering from guides each club writes (RAG).

## Author

**Yasser Alzahrani**, BSc Software Engineering (First-Class Honours), De Montfort University.
[LinkedIn](https://www.linkedin.com/in/yasser-alzahrani1) · [GitHub](https://github.com/HH-WB)
