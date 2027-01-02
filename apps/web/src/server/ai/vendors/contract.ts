import type { TokenUsage } from "../claude";

export type VendorAccess = {
  model: string;
  apiKey: string;
  baseUrl: string | undefined;
  fetch?: typeof fetch | undefined;
  signal: AbortSignal;
};

export type VendorQuestion = { system: string; document: string };

export type VendorAnswer = { text: string | null; usage: TokenUsage };

export type AskVendor = (access: VendorAccess, question: VendorQuestion) => Promise<VendorAnswer>;

export class VendorFailure extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "VendorFailure";
  }
}

export const MAX_OUTPUT_TOKENS = 16_000;

export const TRANSLATION_SCHEMA = {
  type: "object",
  properties: { text: { type: "string" } },
  required: ["text"],
  additionalProperties: false,
} as const;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const at = (value: unknown, field: string): unknown =>
  isObject(value) ? value[field] : undefined;

export const listAt = (value: unknown, field: string): unknown[] => {
  const list = at(value, field);
  return Array.isArray(list) ? list : [];
};

export const countAt = (value: unknown, field: string): number => {
  const count = at(value, field);
  return typeof count === "number" && count > 0 ? count : 0;
};

export function translationIn(raw: string): string | null {
  try {
    const text = at(JSON.parse(raw), "text");
    return typeof text === "string" && text.trim() !== "" ? text : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

export async function postJson(
  { fetch: send = fetch, signal }: Pick<VendorAccess, "fetch" | "signal">,
  url: string,
  headers: Record<string, string>,
  body: Json,
): Promise<unknown> {
  let answer: Response;
  try {
    answer = await send(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal,
    });
    if (answer.ok) return await answer.json();
  } catch {
    throw new VendorFailure("no readable answer");
  }
  await answer.body?.cancel();
  throw new VendorFailure(`status ${answer.status}`);
}
