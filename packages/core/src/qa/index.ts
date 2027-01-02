import type { FormatId } from "../formats/types";
import {
  type CheckId,
  type CheckLevel,
  type CheckSettings,
  DEFAULT_LEVELS,
  type IgnoredFinding,
  isConfigurable,
} from "./check-catalog";
import { applyEdits, type Edit, type Finding, shortenDetail } from "./finding";
import { checkGlossary, type GlossaryTerm } from "./glossary";
import { parseIcu } from "./icu";
import { writesWithoutSpaces } from "./language-rules";
import { checkEdgeSpaces, checkLength, countCharacters, matchEdgeSpaces } from "./length";
import { compareTexts } from "./pair-checks";
import { comparePlaceholders, extractPlaceholders, type PlaceholderSyntax } from "./placeholders";
import { checkReading, type Reading } from "./reading";

export {
  CHECK_DESCRIPTIONS,
  CHECK_IDS,
  CHECK_SETTINGS,
  type CheckDescription,
  type CheckId,
  type CheckLevel,
  type CheckSetting,
  type CheckSettings,
  CONFIGURABLE_CHECKS,
  type ConfigurableCheckId,
  DEFAULT_LEVELS,
  type IgnoredFinding,
  isConfigurable,
  keepCheckSettings,
  LOCKED_CHECKS,
  levelsFor,
} from "./check-catalog";
export type { GlossaryKind, GlossaryTerm, TermRule } from "./glossary";
export { GLOSSARY_KINDS, termRulesFor } from "./glossary";
export { findMarks, type Mark } from "./marks";
export { PLACEHOLDER_SYNTAXES, type PlaceholderSyntax } from "./placeholders";
export type { Mistake, Reading } from "./reading";

export type Check = {
  id: string;
  check: CheckId;
  level: CheckLevel;
  ok: boolean;
  message: string;
  detail?: string;
  fix?: string;
};

export type ChecksInput = {
  source: string;
  target: string;
  lang: string;
  sourceLang?: string;
  maxLength?: number | null;
  glossary: readonly GlossaryTerm[];
  syntax: PlaceholderSyntax;
  levels?: CheckSettings;
  ignored?: readonly IgnoredFinding[];
  reading?: Reading | null;
};

type Result = Omit<Check, "level" | "fix"> & { edits?: readonly Edit[] };

const defaultSourceLanguage = "en";
const mostFindingsPerCheck = 20;
const longestTextToFix = 10_000;

export function syntaxForFormat(format: FormatId): PlaceholderSyntax {
  return format === "arb" ? "icu" : "json";
}

function checkPlaceholders(source: string, target: string, syntax: PlaceholderSyntax): Result {
  const { missing, extra } = comparePlaceholders(
    extractPlaceholders(source, syntax),
    extractPlaceholders(target, syntax),
  );
  const problems = [
    missing.length > 0 ? `Missing ${missing.join(", ")}.` : "",
    extra.length > 0 ? `Not in the source: ${extra.join(", ")}.` : "",
  ].filter((problem) => problem !== "");
  const message = problems.length === 0 ? "Placeholders match the source." : problems.join(" ");
  return {
    id: "placeholders",
    check: "placeholders",
    ok: problems.length === 0,
    message,
    detail: message,
  };
}

function checkBranches(source: string, target: string): Result[] {
  const parsedSource = parseIcu(source);
  if (!parsedSource.ok || !parsedSource.hasBranches) return [];
  const parsedTarget = parseIcu(target);
  const message = parsedTarget.ok ? "Plural and select syntax is valid." : parsedTarget.error;
  return [{ id: "icu", check: "icu", ok: parsedTarget.ok, message, detail: message }];
}

function checkEdges({ source, target, lang }: ChecksInput): Result {
  const matched = matchEdgeSpaces(source, target);
  const isCertain = target.trim() !== "" && source.trim() !== "";
  const addsSpace = matched.length > target.length;
  return {
    id: "edge-spaces",
    check: "edge-spaces",
    ...checkEdgeSpaces(source, target),
    detail: "edge spaces",
    edits:
      isCertain && !(addsSpace && writesWithoutSpaces(lang))
        ? [{ start: 0, end: target.length, text: matched }]
        : undefined,
  };
}

const asResult = ({ check, detail, problem, edits }: Finding): Result => ({
  id: `${check}:${detail}`,
  check,
  ok: false,
  message: `${problem}.`,
  detail,
  edits,
});

function runEveryCheck(input: ChecksInput): Result[] {
  const { source, target, lang, maxLength, glossary, syntax } = input;
  return [
    checkPlaceholders(source, target, syntax),
    ...(syntax === "none" ? [] : checkBranches(source, target)),
    ...(typeof maxLength === "number"
      ? [
          {
            id: "length",
            check: "length" as const,
            ...checkLength(target, maxLength),
            detail: `${countCharacters(target)} of ${maxLength}`,
          },
        ]
      : []),
    checkEdges(input),
    ...checkGlossary(source, target, lang, glossary).map(
      ({ term, ok, message }): Result => ({
        id: `glossary:${term}`,
        check: "glossary",
        ok,
        message,
        detail: shortenDetail(term),
      }),
    ),
    ...compareTexts({
      source,
      target,
      lang,
      sourceLang: input.sourceLang ?? defaultSourceLanguage,
      glossary,
      syntax,
    }).map(asResult),
    ...(input.reading ? checkReading(input.reading, target).map(asResult) : []),
  ];
}

const failingIds = (results: readonly Result[]) =>
  new Set(results.flatMap(({ id, ok }) => (ok ? [] : [id])));

function findFix(
  input: ChecksInput,
  { id, edits }: Result,
  failingBefore: ReadonlySet<string>,
): string | undefined {
  if (edits === undefined || input.target.length > longestTextToFix) return undefined;
  const fixed = applyEdits(input.target, edits);
  if (fixed === null || fixed === input.target) return undefined;
  const failingAfter = failingIds(runEveryCheck({ ...input, target: fixed }));
  const isClean =
    !failingAfter.has(id) && [...failingAfter].every((failing) => failingBefore.has(failing));
  return isClean ? fixed : undefined;
}

export function runChecks(input: ChecksInput): Check[] {
  const results = runEveryCheck(input);
  const failing = failingIds(results);
  const ignored = new Set(
    (input.ignored ?? []).map(({ check, detail }) => `${check} ${shortenDetail(detail)}`),
  );
  const reported = new Map<CheckId, number>();

  return results.flatMap((result): Check[] => {
    const { id, check, ok, message, detail } = result;
    const isLocked = !isConfigurable(check);
    const level = (isLocked ? undefined : input.levels?.[check]) ?? DEFAULT_LEVELS[check];
    if (level === "off") return [];
    if (ok) return [{ id, check, level, ok, message }];
    if (!isLocked && ignored.has(`${check} ${detail}`)) return [];

    const count = reported.get(check) ?? 0;
    if (count >= mostFindingsPerCheck && check !== "glossary") return [];
    reported.set(check, count + 1);
    const fix = findFix(input, result, failing);
    return [{ id, check, level, ok, message, detail, ...(fix === undefined ? {} : { fix }) }];
  });
}

const NEEDS_A_LOOK: ReadonlySet<CheckId> = new Set(["capitalization"]);
const mostFixesPerText = 50;

export function fixText(input: ChecksInput, only?: readonly CheckId[]): string | null {
  const mayFix = (check: CheckId) =>
    only === undefined ? !NEEDS_A_LOOK.has(check) : only.includes(check);
  let text = input.target;
  for (let round = 0; round < mostFixesPerText; round++) {
    const fix = runChecks({ ...input, target: text }).find(
      (found) => found.fix !== undefined && mayFix(found.check),
    )?.fix;
    if (fix === undefined) break;
    text = fix;
  }
  return text === input.target ? null : text;
}

export function blockingErrors(checks: readonly Check[]): string[] {
  return checks.flatMap((check) => (check.level === "error" && !check.ok ? [check.message] : []));
}
