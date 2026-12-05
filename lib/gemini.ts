import "server-only";
import { outputText } from "@/lib/gemini-output";

// Gemini Interactions API over plain fetch (no SDK dependency).
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
// Flash-Lite: fast, cheap, and on the free tier. Override with GEMINI_MODEL if needed.
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

export class GeminiError extends Error {}

export async function generateText(systemInstruction: string, input: string): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new GeminiError("GEMINI_API_KEY is not set");
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    // store: false, so Google does not keep these requests for conversation state.
    body: JSON.stringify({ model: MODEL, system_instruction: systemInstruction, input, store: false }),
    signal: AbortSignal.timeout(30_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = (data as { error?: { message?: string } } | null)?.error?.message ?? res.statusText;
    throw new GeminiError(`Gemini ${res.status}: ${msg}`);
  }
  const text = outputText(data);
  if (!text) throw new GeminiError("Gemini returned no text");
  return text;
}
