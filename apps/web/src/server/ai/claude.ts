import Anthropic from "@anthropic-ai/sdk";
import type { AutoParseableOutputFormat } from "@anthropic-ai/sdk/lib/parser";
import type { PictureType } from "@tessera/core/picture";
import { type Message, show } from "~/i18n/text";
import { toBase64 } from "../base64";

export type ClaudeSettings = {
  apiKey: string;
  baseUrl?: string | undefined;
  model: string;
  fetch?: typeof fetch | undefined;
  signal?: AbortSignal | undefined;
};

export type TokenUsage = { inputTokens: number; outputTokens: number };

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

const MAX_OUTPUT_TOKENS = 16_000;
const REQUEST_TIMEOUT_MS = 60_000;
const RATE_LIMIT_RETRIES = 3;

export function openClaude(settings: ClaudeSettings): Anthropic {
  return new Anthropic({
    apiKey: settings.apiKey,
    baseURL: settings.baseUrl ?? null,
    maxRetries: RATE_LIMIT_RETRIES,
    timeout: REQUEST_TIMEOUT_MS,
    ...(settings.fetch === undefined ? {} : { fetch: settings.fetch }),
  });
}

export function explain(error: unknown, usage: TokenUsage): ClaudeFailure | null {
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError
  ) {
    return new ClaudeFailure("key", { key: "ai.keyRejected" }, usage);
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new ClaudeFailure("busy", { key: "ai.busy" }, usage);
  }
  if (
    error instanceof Anthropic.APIConnectionError ||
    error instanceof Anthropic.APIUserAbortError
  ) {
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

export const isUnreadableAnswer = (error: unknown): boolean =>
  error instanceof Anthropic.AnthropicError;

const contentOf = ({
  document,
  picture,
}: {
  document: string;
  picture?: { bytes: Uint8Array; type: PictureType };
}): Anthropic.MessageParam["content"] =>
  picture === undefined
    ? document
    : [
        {
          type: "image",
          source: { type: "base64", media_type: picture.type, data: toBase64(picture.bytes) },
        },
        { type: "text", text: document },
      ];

export async function askClaude<Answer>(
  client: Anthropic,
  { model, signal }: Pick<ClaudeSettings, "model" | "signal">,
  question: {
    system: string;
    document: string;
    picture?: { bytes: Uint8Array; type: PictureType };
    format: AutoParseableOutputFormat<Answer>;
  },
): Promise<{ answer: Answer | null; stopReason: string | null; usage: TokenUsage }> {
  const message = await client.messages.parse(
    {
      model,
      max_tokens: MAX_OUTPUT_TOKENS,
      system: question.system,
      messages: [{ role: "user", content: contentOf(question) }],
      output_config: { effort: "medium", format: question.format },
    },
    signal === undefined ? {} : { signal },
  );
  return {
    answer: message.parsed_output,
    stopReason: message.stop_reason,
    usage: {
      inputTokens:
        message.usage.input_tokens +
        (message.usage.cache_creation_input_tokens ?? 0) +
        (message.usage.cache_read_input_tokens ?? 0),
      outputTokens: message.usage.output_tokens,
    },
  };
}
