import type { ApiChecks, ApiImport, ApiMemoryImportRequest, ApiStatus } from "@tessera/core/api";
import { MAX_FILE_BYTES } from "@tessera/core/formats/types";
import { untranslated } from "~/i18n/text";
import { type KeyScope, requireScope } from "./authz";
import { importOf } from "./import-input";
import {
  cursorOf,
  fields,
  InputError,
  language,
  namespaceOf,
  oneOf,
  text,
  wholeText,
} from "./input";
import type { Db } from "./platform";
import { listFindings } from "./repo/checks";
import {
  applySourceImport,
  applyTranslationImport,
  type ExportedFile,
  exportProject,
  previewSourceImport,
  previewTranslationImport,
} from "./repo/files";
import { listNamespaces } from "./repo/namespaces";
import type { Project } from "./repo/projects";
import { getCoverage, requireTargetLanguage } from "./repo/strings";

const isOn = (value: string | null) => value === "1" || value === "true";

export async function readStatus(db: Db, project: Project): Promise<ApiStatus> {
  const [coverage, namespaces] = await Promise.all([
    getCoverage(db, project),
    listNamespaces(db, project),
  ]);
  const { name, slug, sourceLang, fileFormat, languages } = project;
  return {
    project: {
      name,
      slug,
      sourceLang,
      fileFormat,
      languages,
      namespaces: namespaces.map(({ namespace }) => namespace),
    },
    keys: coverage[0]?.total ?? 0,
    coverage,
  };
}

export async function importFile(
  db: Db,
  project: Project,
  body: unknown,
  query: URLSearchParams,
  scopes: readonly KeyScope[],
  now: Date,
): Promise<ApiImport> {
  const data = importOf(fields(body), project.fileFormat);
  requireScope(scopes, data.kind === "source" ? ["write"] : ["write", "translate"]);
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
    throw new InputError(
      untranslated("Say which language to export with ?lang=, for example ?lang=vi."),
    );
  }
  const [file] = await exportProject(db, project, {
    languages: [language(lang, "field.language")],
    onlyApproved: isOn(query.get("approvedOnly")),
    missing: oneOf(query.get("missing") ?? "omit", ["empty", "omit"], "field.missingTranslations"),
    namespace: namespaceOf(query.get("namespace")),
  });
  if (file === undefined) throw new Error("the export produced no file");
  return file;
}

export function memoryImportOf(body: unknown): ApiMemoryImportRequest {
  const given = fields(body);
  return {
    filename: text(given.filename, "field.fileName", 255),
    text: wholeText(given.text, "field.thisFile", MAX_FILE_BYTES),
  };
}

export function memoryPartOf(query: URLSearchParams): number {
  const given = query.get("part") ?? "1";
  if (!/^[1-9]\d{0,4}$/.test(given)) {
    throw new InputError(
      untranslated("Say which part to export with a whole number, for example ?part=2."),
    );
  }
  return Number(given);
}

export async function readFindings(
  db: Db,
  target: Project,
  query: URLSearchParams,
): Promise<ApiChecks> {
  const lang = query.get("lang");
  const cursor = query.get("cursor");
  let after: unknown = null;
  try {
    after = cursor === null ? null : JSON.parse(cursor);
  } catch {
    throw new InputError(
      untranslated("The cursor cannot be read. Pass nextCursor of the previous answer."),
    );
  }
  if (lang !== null) requireTargetLanguage(target, language(lang, "field.language"));
  const page = await listFindings(db, target, {
    languages: lang === null ? target.languages : [lang],
    cursor: cursorOf(after),
  });
  return {
    ...page,
    nextCursor: page.nextCursor === null ? null : JSON.stringify(page.nextCursor),
  };
}
