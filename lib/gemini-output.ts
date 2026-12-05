// Pure helper (no imports) so `node --test lib/gemini-output.test.ts` can run it.

type Block = { type?: string; text?: string };
type Step = { type?: string; content?: Block[] };

/** Text of the model's final output, from either the convenience field or the steps. */
export function outputText(data: unknown): string {
  const d = data as { output_text?: unknown; steps?: Step[] };
  if (typeof d?.output_text === "string" && d.output_text.trim()) return d.output_text.trim();
  const outputs = (d?.steps ?? []).filter((s) => s.type === "model_output");
  const last = outputs[outputs.length - 1];
  return (last?.content ?? [])
    .filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("")
    .trim();
}
