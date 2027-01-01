import Anthropic from "@anthropic-ai/sdk";
import { jsonSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/json-schema";
import { blockingErrors, runChecks } from "@tessera/core/qa/index";
import { type Message, show, type Untranslated, untranslated } from "~/i18n/text";
import {
  buildDraftDocument,
  type DraftRequest,
  type RejectedAttempt,
  SYSTEM_PROMPT,
} from "./prompt";

export type ClaudeSettings = {
  apiKey: string;
  baseUrl?: string | undefined;
  model: string;
  fetch?: typeof fetch;
};

export type TokenUsage = { inputTokens: number; outputTokens: number };

export type DraftOutcome =
  | { ok: true; text: string; usage: TokenUsage }
  | { ok: false; reason: Message | Untranslated; usage: TokenUsage };

export type ClaudeFailureKind = "key" | "busy" | "request" | "unreachable";

export class ClaudeFailure extends Error {
  readonly kind: ClaudeFailureKind;
  readonly shown: Message;
  readonly usage: TokenUsage;

  constructor(kind: ClaudeFailureKind, shown: Message, usage: TokenUsage) {
    super(show("en", shown));
    this.shown = shown;
    this.name = "ClaudeFailure";
    this.kind = kind;
    this.usage = usage;
  }
}

const ATTEMPTS = 2;
const MAX_OUTPUT_TOKENS = 16_000;
const REQUEST_TIMEOUT_MS = 60_000;
const RATE_LIMIT_RETRIES = 3;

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

function explain(error: unknown, usage: TokenUsage): ClaudeFailure | null {
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError
  ) {
    return new ClaudeFailure("key", { key: "ai.keyRejected" }, usage);
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new ClaudeFailure("busy", { key: "ai.busy" }, usage);
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new ClaudeFailure("unreachable", { key: "ai.unreachable" }, usage);
  }
  if (error instanceof Anthropic.APIError) {
    const status = error.status ?? 0;
    return status >= 500
      ? new ClaudeFailure("unreachable", { key: "ai.trouble" }, usage)
      : new ClaudeFailure("request", { key: "ai.notAccepted", values: { status } }, usage);
  }
  return null;
}

async function ask(
  client: Anthropic,
  model: string,
  request: DraftRequest,
  rejected: RejectedAttempt | undefined,
): Promise<{ reply: Reply; usage: TokenUsage }> {
  const message = await client.messages.parse({
    model,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: buildDraftDocument(request, rejected) }],
    output_config: { effort: "medium", format: translationFormat },
  });
  const usage = {
    inputTokens:
      message.usage.input_tokens +
      (message.usage.cache_creation_input_tokens ?? 0) +
      (message.usage.cache_read_input_tokens ?? 0),
    outputTokens: message.usage.output_tokens,
  };
  const stopped = STOPPED[message.stop_reason ?? ""];
  if (stopped !== undefined) return { reply: stopped, usage };
  const text = message.parsed_output?.text ?? "";
  if (message.stop_reason !== "end_turn" || text.trim() === "") {
    return { reply: { unusable: { key: "ai.emptyReply" }, retry: true }, usage };
  }
  return { reply: { text }, usage };
}

export async function draftTranslation(
  settings: ClaudeSettings,
  request: DraftRequest,
): Promise<DraftOutcome> {
  const client = new Anthropic({
    apiKey: settings.apiKey,
    baseURL: settings.baseUrl ?? null,
    maxRetries: RATE_LIMIT_RETRIES,
    timeout: REQUEST_TIMEOUT_MS,
    ...(settings.fetch === undefined ? {} : { fetch: settings.fetch }),
  });
  const usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
  let rejected: RejectedAttempt | undefined;
  let withinRules: string | null = null;
  let reason: Message | Untranslated = { key: "ai.wrongShape" };

  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    let answer: Awaited<ReturnType<typeof ask>>;
    try {
      answer = await ask(client, settings.model, request, rejected);
    } catch (error) {
      const failure = explain(error, usage);
      if (failure !== null) throw failure;
      if (!(error instanceof Anthropic.AnthropicError)) throw error;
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
