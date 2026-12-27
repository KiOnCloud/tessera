import type { FileFormatId } from "../formats/types";
import { checkGlossary, type GlossaryTerm } from "./glossary";
import { parseIcu } from "./icu";
import { checkEdgeSpaces, checkLength } from "./length";
import { comparePlaceholders, extractPlaceholders, type PlaceholderSyntax } from "./placeholders";

export type { GlossaryKind, GlossaryTerm, TermRule } from "./glossary";
export { GLOSSARY_KINDS, termRulesFor } from "./glossary";
export { findMarks, type Mark } from "./marks";
export { PLACEHOLDER_SYNTAXES, type PlaceholderSyntax } from "./placeholders";

export type Check = {
  id: string;
  level: "error" | "warn";
  ok: boolean;
  message: string;
};

export type ChecksInput = {
  source: string;
  target: string;
  lang: string;
  maxLength?: number | null;
  glossary: readonly GlossaryTerm[];
  syntax: PlaceholderSyntax;
};

export function syntaxForFormat(format: FileFormatId): PlaceholderSyntax {
  return format === "arb" ? "icu" : "json";
}

function checkPlaceholders(source: string, target: string, syntax: PlaceholderSyntax): Check {
  const { missing, extra } = comparePlaceholders(
    extractPlaceholders(source, syntax),
    extractPlaceholders(target, syntax),
  );
  const problems = [
    missing.length > 0 ? `Missing ${missing.join(", ")}.` : "",
    extra.length > 0 ? `Not in the source: ${extra.join(", ")}.` : "",
  ].filter((problem) => problem !== "");
  return {
    id: "placeholders",
    level: "error",
    ok: problems.length === 0,
    message: problems.length === 0 ? "Placeholders match the source." : problems.join(" "),
  };
}

function checkBranches(source: string, target: string): Check[] {
  const parsedSource = parseIcu(source);
  if (!parsedSource.ok || !parsedSource.hasBranches) return [];
  const parsedTarget = parseIcu(target);
  return [
    {
      id: "icu",
      level: "error",
      ok: parsedTarget.ok,
      message: parsedTarget.ok ? "Plural and select syntax is valid." : parsedTarget.error,
    },
  ];
}

export function runChecks(input: ChecksInput): Check[] {
  const { source, target, syntax } = input;
  const checks: Check[] = [checkPlaceholders(source, target, syntax)];
  if (syntax !== "none") {
    checks.push(...checkBranches(source, target));
  }
  if (typeof input.maxLength === "number") {
    checks.push({ id: "length", level: "warn", ...checkLength(target, input.maxLength) });
  }
  checks.push({ id: "edge-spaces", level: "warn", ...checkEdgeSpaces(source, target) });
  for (const finding of checkGlossary(source, target, input.lang, input.glossary)) {
    checks.push({
      id: `glossary:${finding.term}`,
      level: "warn",
      ok: finding.ok,
      message: finding.message,
    });
  }
  return checks;
}

export function blockingErrors(checks: readonly Check[]): string[] {
  return checks.flatMap((check) => (check.level === "error" && !check.ok ? [check.message] : []));
}
