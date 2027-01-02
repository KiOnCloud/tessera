import {
  type AskVendor,
  at,
  countAt,
  listAt,
  MAX_OUTPUT_TOKENS,
  postJson,
  TRANSLATION_SCHEMA,
  translationIn,
} from "./contract";

const GEMINI_URL = "https://generativelanguage.googleapis.com";

export const askGoogle: AskVendor = async (access, { system, document }) => {
  const answer = await postJson(
    access,
    `${access.baseUrl ?? GEMINI_URL}/v1beta/models/${encodeURIComponent(access.model)}:generateContent`,
    { "x-goog-api-key": access.apiKey },
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: document }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseJsonSchema: TRANSLATION_SCHEMA,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
      },
    },
  );
  const [candidate] = listAt(answer, "candidates");
  const usage = at(answer, "usageMetadata");
  const written = listAt(at(candidate, "content"), "parts")
    .filter((part) => at(part, "thought") !== true)
    .map((part) => String(at(part, "text") ?? ""))
    .join("");
  return {
    text: at(candidate, "finishReason") === "STOP" ? translationIn(written) : null,
    usage: {
      inputTokens: countAt(usage, "promptTokenCount"),
      outputTokens: countAt(usage, "candidatesTokenCount") + countAt(usage, "thoughtsTokenCount"),
    },
  };
};
