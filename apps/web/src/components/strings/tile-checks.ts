import {
  type Check,
  type GlossaryTerm,
  levelsFor,
  runChecks,
  syntaxForFormat,
} from "@tessera/core/qa/index";
import type { Project } from "~/server/repo/projects";
import type { StringRow } from "~/server/repo/strings";

export function checksOf(
  project: Project,
  row: StringRow,
  typed: { lang: string; text: string },
  glossary: readonly GlossaryTerm[],
): Check[] {
  return runChecks({
    source: row.sourceText,
    target: typed.text,
    lang: typed.lang,
    sourceLang: project.sourceLang,
    maxLength: row.maxLength,
    glossary,
    syntax: syntaxForFormat(project.fileFormat),
    levels: levelsFor(project.checks, project.languageChecks[typed.lang]),
    ignored: row.ignored[typed.lang] ?? [],
    reading: row.readings[typed.lang] ?? null,
  });
}
