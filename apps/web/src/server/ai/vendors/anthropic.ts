import { jsonSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/json-schema";
import { askClaude, explain, isUnreadableAnswer, openClaude } from "../claude";
import { type AskVendor, TRANSLATION_SCHEMA, VendorFailure } from "./contract";

const format = jsonSchemaOutputFormat(TRANSLATION_SCHEMA);
const nothing = { inputTokens: 0, outputTokens: 0 };

export const askAnthropic: AskVendor = async (access, question) => {
  try {
    const { answer, stopReason, usage } = await askClaude(openClaude(access), access, {
      ...question,
      format,
    });
    const text = answer?.text ?? "";
    return { text: stopReason === "end_turn" && text.trim() !== "" ? text : null, usage };
  } catch (error) {
    const failure = explain(error, nothing);
    if (failure !== null) throw new VendorFailure(failure.kind);
    if (!isUnreadableAnswer(error)) throw error;
    return { text: null, usage: nothing };
  }
};
