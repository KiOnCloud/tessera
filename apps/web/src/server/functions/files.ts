import { createServerFn } from "@tanstack/react-start";
import type { ExportNotes, ImportPreview, ImportResult } from "@tessera/core/api";
import { exportOf } from "../export-input";
import { guardedProject } from "../guard";
import { importOf } from "../import-input";
import { fields, type ProjectInput, slugOf } from "../input";
import { platform } from "../platform";
import { exportProject } from "../repo/file-export";
import { sample } from "../repo/uploaded-file";
import { applyImport, previewImport } from "../run-import";

const importWithSlug = (input: ProjectInput) => ({ ...slugOf(input), ...importOf(fields(input)) });

export const previewImportFn = createServerFn({ method: "POST" })
  .validator(importWithSlug)
  .handler(
    guardedProject(
      "file.import",
      ({ data, project }): Promise<ImportPreview> => previewImport(platform.db, project, data),
    ),
  );

export const applyImportFn = createServerFn({ method: "POST" })
  .validator(importWithSlug)
  .handler(
    guardedProject(
      "file.import",
      ({ data, user, project }): Promise<ImportResult> =>
        applyImport(platform.db, project, data, user.id, new Date()),
    ),
  );

export const checkExportFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => ({ ...slugOf(input), query: fields(fields(input).query) }))
  .handler(
    guardedProject("file.export", async ({ data, project }): Promise<ExportNotes> => {
      const files = await exportProject(platform.db, project, exportOf(project, data.query));
      return { losses: sample(files.flatMap((file) => file.losses)) };
    }),
  );
