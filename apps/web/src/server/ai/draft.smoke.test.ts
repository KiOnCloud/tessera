import { blockingErrors, type GlossaryTerm, runChecks } from "@tessera/core/qa/index";
import { describe, expect, inject, test } from "vitest";
import { draftTranslation } from "./draft";
import type { DraftRequest } from "./prompt";

declare module "vitest" {
  interface ProvidedContext {
    claudeKey: string;
    claudeModel: string;
  }
}

const apiKey = inject("claudeKey");
const model = inject("claudeModel");

const glossary: GlossaryTerm[] = [
  { term: "Tessera", kind: "keep", caseSensitive: true, translations: {} },
  {
    term: "pickup",
    kind: "translate",
    caseSensitive: false,
    translations: { vi: "nhận tại quầy" },
  },
];

const base = {
  sourceLang: "en",
  targetLang: "vi",
  context: null,
  maxLength: null,
  syntax: "json",
  glossary,
  samples: [{ source: "Add to cart", translation: "Thêm vào giỏ" }],
  about: null,
  languageNote: null,
  nearby: [],
  previous: null,
} satisfies Partial<DraftRequest>;

const samples: { name: string; request: DraftRequest }[] = [
  { name: "plain text", request: { ...base, source: "Save changes", context: "Button" } },
  { name: "a placeholder", request: { ...base, source: "Welcome back, {{name}}!" } },
  {
    name: "two placeholders",
    request: { ...base, source: "{{count}} of {{total}} files uploaded" },
  },
  {
    name: "a plural",
    request: {
      ...base,
      syntax: "icu",
      source: "{count, plural, one {# item in your cart} other {# items in your cart}}",
    },
  },
  {
    name: "glossary terms",
    request: { ...base, source: "Your Tessera order is ready for pickup at {{store}}" },
  },
  {
    name: "a length limit",
    request: { ...base, source: "Continue to payment", context: "Button", maxLength: 24 },
  },
];

describe.skipIf(apiKey === "")("drafts from the Claude API", () => {
  test.each(samples)(
    "$name is drafted in Vietnamese and passes every check",
    async ({ request }) => {
      const outcome = await draftTranslation({ apiKey, model }, request);

      expect(outcome).toMatchObject({ ok: true });
      if (!outcome.ok) return;
      const checks = runChecks({
        source: request.source,
        target: outcome.text,
        lang: request.targetLang,
        maxLength: request.maxLength,
        glossary: request.glossary,
        syntax: request.syntax,
      });
      expect(blockingErrors(checks)).toEqual([]);
      expect(checks.filter((check) => !check.ok)).toEqual([]);
      expect(outcome.usage.outputTokens).toBeGreaterThan(0);
    },
  );
});
