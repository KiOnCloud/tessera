import { jsonSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/json-schema";
import { blockingErrors, runChecks } from "@tessera/core/qa/index";
import { type Message, type Untranslated, untranslated } from "~/i18n/text";
import {
  askClaude,
  type ClaudeSettings,
  explain,
  isUnreadableAnswer,
  openClaude,
  type TokenUsage,
} from "./claude";
import {
  buildDraftDocument,
  type DraftRequest,
  type RejectedAttempt,
  SYSTEM_PROMPT,
} from "./prompt";

export type DraftOutcome =
  | { ok: true; text: string; usage: TokenUsage }
  | { ok: false; reason: Message | Untranslated; usage: TokenUsage };

const ATTEMPTS = 2;

const translationFormat = jsonSchemaOutputFormat({
  type: "object",
  properties: { text: { type: "string" } },
  required: ["text"],
  additionalProperties: false,
} as const);

type Reply = { text: string } | { unusable: Message; retry: boolean };

const STOPPED: Partial<Record<string, { unusable: Message; retry: boolean }>> = {
  refusal: { unusable: { key: "ai.declined" }, retry: false },
  max_tokens: { unusable: { key: "ai.cutOff" }, retry: false },
  schema_enforcement_failed: {
    unusable: { key: "ai.wrongShape" },
    retry: true,
  },
};

async function ask(
  client: ReturnType<typeof openClaude>,
  settings: ClaudeSettings,
  request: DraftRequest,
  rejected: RejectedAttempt | undefined,
): Promise<{ reply: Reply; usage: TokenUsage }> {
  const { answer, stopReason, usage } = await askClaude(client, settings, {
    system: SYSTEM_PROMPT,
    document: buildDraftDocument(request, rejected),
    format: translationFormat,
  });
  const stopped = STOPPED[stopReason ?? ""];
  if (stopped !== undefined) return { reply: stopped, usage };
  const text = answer?.text ?? "";
  if (stopReason !== "end_turn" || text.trim() === "") {
    return { reply: { unusable: { key: "ai.emptyReply" }, retry: true }, usage };
  }
  return { reply: { text }, usage };
}

export async function draftTranslation(
  settings: ClaudeSettings,
  request: DraftRequest,
): Promise<DraftOutcome> {
  const client = openClaude(settings);
  const usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
  let rejected: RejectedAttempt | undefined;
  let withinRules: string | null = null;
  let reason: Message | Untranslated = { key: "ai.wrongShape" };

  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    let answer: Awaited<ReturnType<typeof ask>>;
    try {
      answer = await ask(client, settings, request, rejected);
    } catch (error) {
      const failure = explain(error, usage);
      if (failure !== null) throw failure;
      if (!isUnreadableAnswer(error)) throw error;
      reason = { key: "ai.wrongShape" };
      continue;
    }
    usage.inputTokens += answer.usage.inputTokens;
    usage.outputTokens += answer.usage.outputTokens;
    const { reply } = answer;
    if ("unusable" in reply) {
      reason = reply.unusable;
      if (!reply.retry) break;
      continue;
    }
    const checks = runChecks({
      source: request.source,
      target: reply.text,
      lang: request.targetLang,
      sourceLang: request.sourceLang,
      levels: request.levels,
      maxLength: request.maxLength,
      glossary: request.glossary,
      syntax: request.syntax,
    });
    const blocking = blockingErrors(checks);
    const tooLong = checks.flatMap((check) =>
      check.id === "length" && !check.ok ? [check.message] : [],
    );
    if (blocking.length === 0) {
      if (tooLong.length === 0) return { ok: true, text: reply.text, usage };
      withinRules = reply.text;
    }
    rejected = { text: reply.text, problems: [...blocking, ...tooLong] };
    reason = untranslated(blocking.join(" "));
  }

  if (withinRules !== null) return { ok: true, text: withinRules, usage };
  return { ok: false, reason, usage };
}
