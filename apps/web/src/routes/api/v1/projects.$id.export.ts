import { createFileRoute } from "@tanstack/react-router";
import { exportFile } from "~/server/api-v1";
import { fileDownload } from "~/server/export-download";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";

export const Route = createFileRoute("/api/v1/projects/$id/export")({
  server: {
    handlers: {
      GET: guardedKeyRoute("file.export", async ({ request, project }) =>
        fileDownload(await exportFile(platform.db, project, new URL(request.url).searchParams)),
      ),
    },
  },
});
