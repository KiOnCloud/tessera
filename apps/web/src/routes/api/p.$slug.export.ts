import { createFileRoute } from "@tanstack/react-router";
import { holdsEveryLanguage } from "@tessera/core/formats/file-names";
import { fileDownload, zipDownload } from "~/server/export-download";
import { exportOf, exportsEveryLanguage } from "~/server/export-input";
import { guardedProjectRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { exportProject } from "~/server/repo/file-export";

export const Route = createFileRoute("/api/p/$slug/export")({
  server: {
    handlers: {
      GET: guardedProjectRoute("file.export", async ({ request, project }) => {
        const query = Object.fromEntries(new URL(request.url).searchParams);
        const options = exportOf(project, query);
        const files = await exportProject(platform.db, project, options);
        const [only] = files;
        const isOneFile =
          !exportsEveryLanguage(query) || holdsEveryLanguage(options.format ?? project.fileFormat);
        return files.length === 1 && isOneFile && only !== undefined
          ? fileDownload(only)
          : zipDownload(files, `${project.slug}.zip`);
      }),
    },
  },
});
