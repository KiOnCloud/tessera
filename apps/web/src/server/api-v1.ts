import type {
  ApiChecks,
  ApiEntries,
  ApiImport,
  ApiMemoryImportRequest,
  ApiStatus,
} from "@tessera/core/api";
import { FORMAT_IDS, MAX_FILE_BYTES } from "@tessera/core/formats/types";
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
import { type ExportedFile, exportProject, readEntries } from "./repo/file-export";
import { listNamespaces } from "./repo/namespaces";
import type { Project } from "./repo/projects";
import { getCoverage, requireTargetLanguage } from "./repo/strings";
import { applyImport, previewImport } from "./run-import";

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
  const wanted = importOf(fields(body), project.fileFormat);
  requireScope(scopes, wanted.kind === "translation" ? ["write", "translate"] : ["write"]);
  return isOn(query.get("dryRun"))
    ? { dryRun: true, preview: await previewImport(db, project, wanted) }
    : { dryRun: false, result: await applyImport(db, project, wanted, null, now) };
}

function languageAsked(query: URLSearchParams): string {
  const lang = query.get("lang");
  if (lang === null || lang === "") {
    throw new InputError(
      untranslated("Say which language to export with ?lang=, for example ?lang=vi."),
    );
  }
  return language(lang, "field.language");
}

export async function exportFile(
  db: Db,
  project: Project,
  query: URLSearchParams,
): Promise<ExportedFile> {
  const format = query.get("format");
  const [file] = await exportProject(db, project, {
    languages: [languageAsked(query)],
    onlyApproved: isOn(query.get("approvedOnly")),
    missing: oneOf(query.get("missing") ?? "omit", ["empty", "omit"], "field.missingTranslations"),
    namespace: namespaceOf(query.get("namespace")),
    ...(format === null ? {} : { format: oneOf(format, FORMAT_IDS, "field.fileFormat") }),
  });
  if (file === undefined) throw new Error("the export produced no file");
  return file;
}

export async function readEntriesOf(
  db: Db,
  project: Project,
  query: URLSearchParams,
): Promise<ApiEntries> {
  const lang = languageAsked(query);
  const entries = await readEntries(db, project, {
    lang,
    onlyApproved: isOn(query.get("approvedOnly")),
    namespace: namespaceOf(query.get("namespace")),
  });
  return { lang, entries };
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
