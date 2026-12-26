import type { ApiImport, ApiStatus } from "@tessera/core/api";
import { importOf } from "./import-input";
import { fields, InputError, language, oneOf } from "./input";
import type { Db } from "./platform";
import {
  applySourceImport,
  applyTranslationImport,
  type ExportedFile,
  exportProject,
  previewSourceImport,
  previewTranslationImport,
} from "./repo/files";
import type { Project } from "./repo/projects";
import { getCoverage } from "./repo/strings";

const isOn = (value: string | null) => value === "1" || value === "true";

export async function readStatus(db: Db, project: Project): Promise<ApiStatus> {
  const coverage = await getCoverage(db, project);
  const { name, slug, sourceLang, fileFormat, languages } = project;
  return {
    project: { name, slug, sourceLang, fileFormat, languages },
    keys: coverage[0]?.total ?? 0,
    coverage,
  };
}

export async function importFile(
  db: Db,
  project: Project,
  body: unknown,
  query: URLSearchParams,
  now: Date,
): Promise<ApiImport> {
  const data = importOf(fields(body), project.fileFormat);
  if (isOn(query.get("dryRun"))) {
    const preview =
      data.kind === "source"
        ? await previewSourceImport(db, project, data.file)
        : await previewTranslationImport(db, project, data.file, data);
    return { dryRun: true, preview };
  }
  if (data.kind === "source") {
    const result = await applySourceImport(db, project, data.file, data, null, now);
    return { dryRun: false, result: { kind: "source", ...result } };
  }
  const result = await applyTranslationImport(db, project, data.file, data, null, now);
  return { dryRun: false, result: { kind: "translation", ...result } };
}

export async function exportFile(
  db: Db,
  project: Project,
  query: URLSearchParams,
): Promise<ExportedFile> {
  const lang = query.get("lang");
  if (lang === null || lang === "") {
    throw new InputError("Say which language to export with ?lang=, for example ?lang=vi.");
  }
  const [file] = await exportProject(db, project, {
    languages: [language(lang, "Language")],
    onlyApproved: isOn(query.get("approvedOnly")),
    missing: oneOf(query.get("missing") ?? "omit", ["empty", "omit"], "Missing translations"),
  });
  if (file === undefined) throw new Error("the export produced no file");
  return file;
}
