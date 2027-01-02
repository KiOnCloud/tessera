import { FORMAT_IDS } from "@tessera/core/formats/types";
import { language, oneOf, optionalNamespace } from "./input";
import type { ExportOptions } from "./repo/file-export";
import type { Project } from "./repo/projects";

export const ALL_LANGUAGES = "all";

type ExportQuery = Partial<
  Record<"lang" | "approved" | "missing" | "namespace" | "format", unknown>
>;

const given = (value: unknown) => (value === undefined || value === "" ? null : value);

export const exportsEveryLanguage = ({ lang }: ExportQuery) =>
  (given(lang) ?? ALL_LANGUAGES) === ALL_LANGUAGES;

export function exportOf(target: Project, query: ExportQuery): ExportOptions {
  const format = given(query.format);
  return {
    languages: exportsEveryLanguage(query)
      ? [target.sourceLang, ...target.languages]
      : [language(query.lang, "field.language")],
    onlyApproved: query.approved === "1",
    missing: oneOf(given(query.missing) ?? "empty", ["empty", "omit"], "field.missingTranslations"),
    namespace: optionalNamespace(given(query.namespace)),
    ...(format === null ? {} : { format: oneOf(format, FORMAT_IDS, "field.fileFormat") }),
  };
}
