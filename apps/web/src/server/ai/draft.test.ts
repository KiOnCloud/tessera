import { expect, test } from "vitest";
import { untranslated } from "~/i18n/text";
import { ClaudeFailure } from "./claude";
import { draftTranslation } from "./draft";
import type { DraftRequest } from "./prompt";
import {
  type Recorded,
  refused,
  replay,
  sentDocument,
  stopped,
  translated,
} from "./recorded-claude";

const greeting: DraftRequest = {
  sourceLang: "en",
  targetLang: "vi",
  source: "Good morning, {{name}}",
  context: null,
  maxLength: null,
  syntax: "json",
  glossary: [],
  samples: [],
  about: null,
  languageNote: null,
  nearby: [],
  previous: null,
};

const SECRET = "sk-recorded-secret";

function drafting(recorded: readonly Recorded[], request: DraftRequest = greeting) {
  const { fetch, calls } = replay(recorded);
  const outcome = draftTranslation(
    { apiKey: SECRET, baseUrl: "https://claude.test", model: "claude-haiku-5-5", fetch },
    request,
  );
  return { outcome, calls };
}

test("a draft that passes the checks is returned after one request, with its token count", async () => {
  const { outcome, calls } = drafting([translated("Chào buổi sáng, {{name}}")]);
  expect(await outcome).toEqual({
    ok: true,
    text: "Chào buổi sáng, {{name}}",
    usage: { inputTokens: 400, outputTokens: 30 },
  });
  expect(calls).toHaveLength(1);
  expect(calls[0]?.url).toBe("https://claude.test/v1/messages");
  expect(calls[0]?.headers.get("authorization")).toBe(`Bearer ${SECRET}`);
  expect(calls[0]?.body).toMatchObject({
    model: "claude-haiku-5-5",
    output_config: { effort: "medium", format: { type: "json_schema" } },
  });
  expect(sentDocument(calls[0]).source).toBe("Good morning, {{name}}");
});

test("the instructions travel as the system prompt and the string as data in the user message", async () => {
  const { outcome, calls } = drafting([translated("Chào buổi sáng, {{name}}")]);
  await outcome;
  expect(String(calls[0]?.body.system)).not.toContain("Good morning");
  expect(calls[0]?.body.messages).toHaveLength(1);
});

test("a draft that loses a placeholder is sent back once with the failed check", async () => {
  const { outcome, calls } = drafting([
    translated("Chào buổi sáng", { input: 400, output: 20 }),
    translated("Chào buổi sáng, {{name}}", { input: 460, output: 30 }),
  ]);
  expect(await outcome).toEqual({
    ok: true,
    text: "Chào buổi sáng, {{name}}",
    usage: { inputTokens: 860, outputTokens: 50 },
  });
  expect(calls).toHaveLength(2);
  expect(sentDocument(calls[0]).previous_attempt).toBeUndefined();
  expect(sentDocument(calls[1]).previous_attempt).toEqual({
    text: "Chào buổi sáng",
    failed_checks: ["Missing {{name}}."],
  });
});

test("a draft that is still wrong after the retry is not returned as a translation", async () => {
  const { outcome, calls } = drafting([translated("Chào buổi sáng"), translated("Xin chào")]);
  expect(await outcome).toEqual({
    ok: false,
    reason: untranslated("Missing {{name}}."),
    usage: { inputTokens: 800, outputTokens: 60 },
  });
  expect(calls).toHaveLength(2);
});

test("broken plural syntax is retried like a lost placeholder", async () => {
  const plural: DraftRequest = {
    ...greeting,
    source: "{count, plural, one {# item} other {# items}}",
    syntax: "icu",
  };
  const { outcome, calls } = drafting(
    [translated("{count, plural, one {# món}}"), translated("{count, plural, other {# món}}")],
    plural,
  );
  expect(await outcome).toMatchObject({ ok: true, text: "{count, plural, other {# món}}" });
  expect(sentDocument(calls[1]).previous_attempt).toMatchObject({
    failed_checks: ['Every plural or select needs an "other" branch.'],
  });
});

test("a draft over the length limit is retried, and the shorter second draft is kept", async () => {
  const { outcome, calls } = drafting(
    [translated("Thanh toán ngay bây giờ"), translated("Thanh toán")],
    { ...greeting, source: "Pay now", maxLength: 12 },
  );
  expect(await outcome).toMatchObject({ ok: true, text: "Thanh toán" });
  expect(sentDocument(calls[1]).previous_attempt).toEqual({
    text: "Thanh toán ngay bây giờ",
    failed_checks: ["23 characters; the limit is 12."],
  });
});

test("a draft that stays too long is kept for a person to shorten, because length only warns", async () => {
  const { outcome } = drafting(
    [translated("Thanh toán ngay bây giờ"), translated("Thanh toán ngay đi")],
    { ...greeting, source: "Pay now", maxLength: 12 },
  );
  expect(await outcome).toMatchObject({ ok: true, text: "Thanh toán ngay đi" });
});

test("a correct but long first draft is kept when the retry breaks a placeholder", async () => {
  const { outcome } = drafting(
    [translated("Chào buổi sáng tốt lành, {{name}}"), translated("Chào")],
    { ...greeting, maxLength: 10 },
  );
  expect(await outcome).toMatchObject({ ok: true, text: "Chào buổi sáng tốt lành, {{name}}" });
});

test("a rate limit is waited out and the request repeated", async () => {
  const { outcome, calls } = drafting([
    refused(429, "rate_limit_error"),
    refused(429, "rate_limit_error"),
    translated("Chào buổi sáng, {{name}}"),
  ]);
  expect(await outcome).toMatchObject({ ok: true });
  expect(calls).toHaveLength(3);
});

test("a rate limit that does not lift is reported as the API being busy", async () => {
  const { outcome, calls } = drafting(
    Array.from({ length: 4 }, () => refused(429, "rate_limit_error")),
  );
  await expect(outcome).rejects.toMatchObject({ name: "ClaudeFailure", kind: "busy" });
  expect(calls).toHaveLength(4);
});

test("a rejected key is reported without repeating the key", async () => {
  const { outcome, calls } = drafting([refused(401, "authentication_error")]);
  const failure = await outcome.catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(ClaudeFailure);
  expect(failure).toMatchObject({ kind: "key" });
  expect(String((failure as ClaudeFailure).message)).not.toContain(SECRET);
  expect(calls).toHaveLength(1);
});

test("a request the API does not accept points at the model setting", async () => {
  const { outcome } = drafting([refused(400, "invalid_request_error")]);
  await expect(outcome).rejects.toMatchObject({ kind: "request" });
  await expect(drafting([refused(404, "not_found_error")]).outcome).rejects.toThrow("AI_MODEL");
});

test("a refusal is not retried and leaves no translation", async () => {
  const { outcome, calls } = drafting([stopped("refusal")]);
  expect(await outcome).toMatchObject({
    ok: false,
    reason: { key: "ai.declined" },
  });
  expect(calls).toHaveLength(1);
});

test("a reply that does not match the schema is discarded and asked for again", async () => {
  const { outcome, calls } = drafting([
    stopped("schema_enforcement_failed"),
    translated("Chào buổi sáng, {{name}}"),
  ]);
  expect(await outcome).toMatchObject({
    ok: true,
    usage: { inputTokens: 800, outputTokens: 35 },
  });
  expect(sentDocument(calls[1]).previous_attempt).toBeUndefined();
});
