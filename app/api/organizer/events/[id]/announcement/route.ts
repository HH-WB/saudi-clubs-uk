import type { Timestamp } from "firebase-admin/firestore";
import { adminDb, tokenFromRequest } from "@/lib/firebase-admin";
import { DOC_ID } from "@/lib/events";
import { isEventOrganizer } from "@/lib/organizer";
import { GeminiError, generateText } from "@/lib/gemini";

const dateFormat = new Intl.DateTimeFormat("ar", { timeZone: "Europe/London", dateStyle: "full", timeStyle: "short" });
const money = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

const SYSTEM = `أنت تكتب إعلانات قصيرة لقروبات واتساب للأندية الطلابية السعودية في بريطانيا.
- اكتب بلهجة سعودية بيضاء ودودة ومختصرة، من 6 إلى 10 أسطر.
- استخدم إيموجي قليلة ومناسبة.
- استخدم فقط المعلومات المعطاة. لا تخترع أي تفاصيل (لا جوائز ولا أكل ولا أرقام غير موجودة).
- اذكر الموعد بتوقيت لندن كما هو، والمكان، والسعر، والمقاعد المتبقية إن وُجدت.
- قل إن التسجيل بالأسبقية حسب وقت التسجيل، وإن قائمة الانتظار تنقلك تلقائياً لو انفتح مقعد.
- اختم برابط التسجيل كما هو في سطر لحاله.
- أعد نص الإعلان فقط، بدون مقدمة أو شرح أو علامات تنسيق.`;

// Draft a WhatsApp announcement for an event with Gemini. Organizers only.
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const uid = (await tokenFromRequest(request))?.uid;
  if (!uid) return Response.json({ error: "يجب تسجيل الدخول" }, { status: 401 });
  const { id } = await ctx.params;
  if (!DOC_ID.test(id)) return Response.json({ error: "الفعالية غير موجودة" }, { status: 404 });
  const eventRef = adminDb.collection("events").doc(id);
  if (!(await isEventOrganizer(uid, eventRef))) {
    return Response.json({ error: "لست منظماً لهذه الفعالية" }, { status: 403 });
  }

  const event = await eventRef.get();
  const club = await adminDb.collection("clubs").doc(event.get("clubId")).get();
  const price = event.get("pricePence") as number;
  const left = Math.max(0, (event.get("capacity") as number) - ((event.get("seatsTaken") as number) ?? 0));
  const link = `${new URL(request.url).origin}/events/${id}`;

  // Only public event details go to Gemini: no registrations, names or bank details.
  const facts = [
    `النادي: ${club.get("name") ?? ""}`,
    `الفعالية: ${event.get("title")}`,
    `الوصف: ${event.get("description")}`,
    `الموعد: ${dateFormat.format((event.get("startsAt") as Timestamp).toDate())} بتوقيت لندن`,
    `المكان: ${event.get("location")}`,
    `السعر: ${price === 0 ? "مجاناً" : money.format(price / 100)}`,
    `المقاعد المتبقية: ${left ? left : "مكتملة، التسجيل الآن يدخل قائمة الانتظار"}`,
    `رابط التسجيل: ${link}`,
  ].join("\n");

  try {
    let text = await generateText(SYSTEM, facts);
    if (!text.includes(link)) text = `${text}\n\n${link}`; // the link is the point of the message
    return Response.json({ text });
  } catch (e) {
    console.error("announcement:", e instanceof GeminiError ? e.message : e);
    const missingKey = e instanceof GeminiError && e.message.includes("GEMINI_API_KEY");
    return Response.json(
      { error: missingKey ? "مولّد الإعلانات غير مفعّل بعد (مفتاح Gemini ناقص)" : "تعذر توليد الإعلان، حاول بعد شوي" },
      { status: 502 },
    );
  }
}
