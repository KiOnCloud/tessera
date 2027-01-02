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

const OPENAI_URL = "https://api.openai.com";

export const askOpenAi: AskVendor = async (access, { system, document }) => {
  const answer = await postJson(
    access,
    `${access.baseUrl ?? OPENAI_URL}/v1/responses`,
    { authorization: `Bearer ${access.apiKey}` },
    {
      model: access.model,
      instructions: system,
      input: document,
      text: {
        format: {
          type: "json_schema",
          name: "translation",
          strict: true,
          schema: TRANSLATION_SCHEMA,
        },
      },
      max_output_tokens: MAX_OUTPUT_TOKENS,
      store: false,
    },
  );
  const usage = at(answer, "usage");
  const written = listAt(answer, "output")
    .flatMap((item) => listAt(item, "content"))
    .filter((part) => at(part, "type") === "output_text")
    .map((part) => String(at(part, "text")))
    .join("");
  return {
    text: at(answer, "status") === "completed" ? translationIn(written) : null,
    usage: {
      inputTokens: countAt(usage, "input_tokens"),
      outputTokens: countAt(usage, "output_tokens"),
    },
  };
};
