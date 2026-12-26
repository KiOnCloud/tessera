import { createServerFn } from "@tanstack/react-start";
import { FILE_FORMAT_IDS, MAX_FILE_BYTES } from "@tessera/core/formats/types";
import { TRANSLATION_STATUSES } from "@tessera/core/status";
import { guarded } from "../guard";
import { fields, flag, language, oneOf, text, wholeText } from "../input";
import { platform } from "../platform";
import {
  applySourceImport,
  applyTranslationImport,
  previewSourceImport,
  previewTranslationImport,
  type SourcePreview,
  type SourceResult,
  type TranslationPreview,
  type TranslationResult,
} from "../repo/files";
import { requireProject } from "../repo/projects";

export type ImportPreview = SourcePreview | TranslationPreview;
export type ImportResult =
  ({ kind: "source" } & SourceResult) | ({ kind: "translation" } & TranslationResult);

function importOf(input: unknown) {
  const body = fields(input);
  const common = {
    slug: text(body.slug, "Project", 60),
    file: {
      filename: text(body.filename, "File name", 255),
      text: wholeText(body.text, "This file", MAX_FILE_BYTES),
      format: oneOf(body.format, FILE_FORMAT_IDS, "File format"),
    },
  };
  if (oneOf(body.kind, ["source", "translation"], "Kind of file") === "source") {
    return {
      ...common,
      kind: "source" as const,
      deleteRemoved:
        body.deleteRemoved === undefined ? false : flag(body.deleteRemoved, "Delete keys"),
    };
  }
  return {
    ...common,
    kind: "translation" as const,
    lang: language(body.lang, "Language"),
    status: oneOf(body.status, TRANSLATION_STATUSES, "Import as"),
  };
}

export const previewImportFn = createServerFn({ method: "POST" })
  .validator(importOf)
  .handler(
    guarded("file.import", async ({ data, membership }): Promise<ImportPreview> => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      return data.kind === "source"
        ? previewSourceImport(platform.db, project, data.file)
        : previewTranslationImport(platform.db, project, data.file, data);
    }),
  );

export const applyImportFn = createServerFn({ method: "POST" })
  .validator(importOf)
  .handler(
    guarded("file.import", async ({ data, user, membership }): Promise<ImportResult> => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      const now = new Date();
      if (data.kind === "source") {
        const result = await applySourceImport(platform.db, project, data.file, data, user.id, now);
        return { kind: "source", ...result };
      }
      const result = await applyTranslationImport(
        platform.db,
        project,
        data.file,
        data,
        user.id,
        now,
      );
      return { kind: "translation", ...result };
    }),
  );
