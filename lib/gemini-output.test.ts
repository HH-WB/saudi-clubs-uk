// Run: node --test lib/gemini-output.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { outputText } from "./gemini-output.ts";

test("uses output_text when present", () => {
  assert.equal(outputText({ output_text: "  مرحبا  " }), "مرحبا");
});

test("falls back to the last model_output step's text blocks", () => {
  const data = {
    steps: [
      { type: "thought", content: [{ type: "text", text: "thinking" }] },
      { type: "model_output", content: [{ type: "text", text: "سطر 1\n" }, { type: "text", text: "سطر 2" }] },
    ],
  };
  assert.equal(outputText(data), "سطر 1\nسطر 2");
});

test("empty when nothing usable", () => {
  assert.equal(outputText({}), "");
  assert.equal(outputText(null), "");
});
