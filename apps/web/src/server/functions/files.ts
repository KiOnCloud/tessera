import { createServerFn } from "@tanstack/react-start";
import { guardedProject } from "../guard";
import { importOf } from "../import-input";
import { fields, type ProjectInput, text } from "../input";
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

export type ImportPreview = SourcePreview | TranslationPreview;
export type ImportResult =
  ({ kind: "source" } & SourceResult) | ({ kind: "translation" } & TranslationResult);

function importWithSlug(input: ProjectInput) {
  const body = fields(input);
  return { slug: text(body.slug, "field.project", 60), ...importOf(body) };
}

export const previewImportFn = createServerFn({ method: "POST" })
  .validator(importWithSlug)
  .handler(
    guardedProject("file.import", async ({ data, project }): Promise<ImportPreview> => {
      return data.kind === "source"
        ? previewSourceImport(platform.db, project, data.file)
        : previewTranslationImport(platform.db, project, data.file, data);
    }),
  );

export const applyImportFn = createServerFn({ method: "POST" })
  .validator(importWithSlug)
  .handler(
    guardedProject("file.import", async ({ data, user, project }): Promise<ImportResult> => {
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
