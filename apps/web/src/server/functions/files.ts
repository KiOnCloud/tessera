import { createServerFn } from "@tanstack/react-start";
import { guarded } from "../guard";
import { importOf } from "../import-input";
import { fields, text } from "../input";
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

function importWithSlug(input: unknown) {
  const body = fields(input);
  return { slug: text(body.slug, "Project", 60), ...importOf(body) };
}

export const previewImportFn = createServerFn({ method: "POST" })
  .validator(importWithSlug)
  .handler(
    guarded("file.import", async ({ data, membership }): Promise<ImportPreview> => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      return data.kind === "source"
        ? previewSourceImport(platform.db, project, data.file)
        : previewTranslationImport(platform.db, project, data.file, data);
    }),
  );

export const applyImportFn = createServerFn({ method: "POST" })
  .validator(importWithSlug)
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
