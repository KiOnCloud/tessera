import { blockingErrors, runChecks } from "@tessera/core/qa/index";
import type { DraftRequest } from "./prompt";

export function judge(
  request: DraftRequest,
  text: string,
): { blocking: string[]; tooLong: string[] } {
  const checks = runChecks({
    source: request.source,
    target: text,
    lang: request.targetLang,
    sourceLang: request.sourceLang,
    levels: request.levels,
    maxLength: request.maxLength,
    glossary: request.glossary,
    syntax: request.syntax,
  });
  return {
    blocking: blockingErrors(checks),
    tooLong: checks.flatMap((check) => (check.id === "length" && !check.ok ? [check.message] : [])),
  };
}
