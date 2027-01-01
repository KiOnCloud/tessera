export type RecordedCall = { url: string; headers: Headers; body: Record<string, unknown> };

export type Recorded = { status: number; body: unknown; headers?: Record<string, string> };

export type SaidMistake = { n: number; wrong: string; right: string; kind: string; why: string };

export const proofread = (mistakes: readonly SaidMistake[]): Recorded => answered({ mistakes });

export const described = (written: string, description: string): Recorded =>
  answered({ written, description });

export const translated = (text: string, tokens = { input: 400, output: 30 }): Recorded =>
  answered({ text }, tokens);

function answered(answer: object, tokens = { input: 400, output: 30 }): Recorded {
  return {
    status: 200,
    body: {
      id: "msg_recorded",
      type: "message",
      role: "assistant",
      model: "claude-sonnet-5-6",
      content: [
        { type: "thinking", thinking: "", signature: "recorded" },
        { type: "text", text: JSON.stringify(answer) },
      ],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: tokens.input, output_tokens: tokens.output },
    },
  };
}

export const openAiSaid = (text: string, status = "completed"): Recorded => ({
  status: 200,
  body: {
    object: "response",
    status,
    output: [
      { type: "reasoning", summary: [] },
      {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text: JSON.stringify({ text }) }],
      },
    ],
    usage: { input_tokens: 500, output_tokens: 90 },
  },
});

export const openAiRefused = (): Recorded => ({
  status: 200,
  body: {
    object: "response",
    status: "completed",
    output: [{ type: "message", content: [{ type: "refusal", refusal: "No." }] }],
    usage: { input_tokens: 500, output_tokens: 3 },
  },
});

export const geminiSaid = (text: string, finishReason = "STOP"): Recorded => ({
  status: 200,
  body: {
    candidates: [
      {
        finishReason,
        content: {
          role: "model",
          parts: [{ text: "thinking", thought: true }, { text: JSON.stringify({ text }) }],
        },
      },
    ],
    usageMetadata: { promptTokenCount: 600, candidatesTokenCount: 20, thoughtsTokenCount: 50 },
  },
});

export function stopped(reason: string): Recorded {
  return {
    status: 200,
    body: {
      id: "msg_recorded",
      type: "message",
      role: "assistant",
      model: "claude-sonnet-5-6",
      content: [],
      stop_reason: reason,
      stop_sequence: null,
      usage: { input_tokens: 400, output_tokens: 5 },
    },
  };
}

export function refused(status: number, type: string): Recorded {
  return {
    status,
    body: { type: "error", error: { type, message: "recorded error" } },
    headers: { "retry-after-ms": "1" },
  };
}

export function replay(recorded: readonly Recorded[]): {
  fetch: typeof fetch;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const answer: typeof fetch = async (input, init) => {
    const next = recorded[calls.length];
    calls.push({
      url: input instanceof Request ? input.url : String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)),
    });
    if (next === undefined) {
      throw new Error(`No recorded response for request ${calls.length}`);
    }
    return new Response(JSON.stringify(next.body), {
      status: next.status,
      headers: { "content-type": "application/json", ...next.headers },
    });
  };
  return { fetch: answer, calls };
}

type SentPart = { type: string; text?: string; source?: { media_type: string; data: string } };

export function partsOf(body: Record<string, unknown> | undefined): SentPart[] {
  const messages = body?.messages;
  const first: unknown = Array.isArray(messages) ? messages[0] : undefined;
  if (typeof first !== "object" || first === null || !("content" in first)) {
    throw new Error("The request has no user message");
  }
  return Array.isArray(first.content)
    ? first.content
    : [{ type: "text", text: String(first.content) }];
}

export const documentOf = (body: Record<string, unknown> | undefined): Record<string, unknown> =>
  JSON.parse(partsOf(body).find(({ type }) => type === "text")?.text ?? "");

export const sentDocument = (call: RecordedCall | undefined): Record<string, unknown> =>
  documentOf(call?.body);
