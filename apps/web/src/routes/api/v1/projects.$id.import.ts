import { createFileRoute } from "@tanstack/react-router";
import { importFile } from "~/server/api-v1";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { readJson } from "~/server/request-body";

export const Route = createFileRoute("/api/v1/projects/$id/import")({
  server: {
    handlers: {
      POST: guardedKeyRoute("file.import", async ({ request, project, scopes }) =>
        Response.json(
          await importFile(
            platform.db,
            project,
            await readJson(request),
            new URL(request.url).searchParams,
            scopes,
            new Date(),
          ),
        ),
      ),
    },
  },
});
