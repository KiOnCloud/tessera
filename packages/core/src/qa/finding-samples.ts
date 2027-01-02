import { type CheckId, runChecks } from "./index";
import type { PlaceholderSyntax } from "./placeholders";

export type Sample = readonly [source: string, target: string, lang: string];
export type FaultySample = readonly [...Sample, detail: string, fix?: string];

type Reported = { check: CheckId; detail: string | undefined; fix: string | undefined };

export function reportedFor(
  [source, target, lang]: Sample,
  syntax: PlaceholderSyntax = "json",
): Reported[] {
  return runChecks({ source, target, lang, glossary: [], syntax }).flatMap(
    ({ check, ok, detail, fix }) => (ok ? [] : [{ check, detail, fix }]),
  );
}

export const reportedBy = (check: CheckId, sample: Sample, syntax?: PlaceholderSyntax) =>
  reportedFor(sample, syntax).filter((reported) => reported.check === check);
