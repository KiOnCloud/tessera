import { createFileRoute } from "@tanstack/react-router";
import { importFile } from "~/server/api-v1";
import { guardedKeyRoute } from "~/server/guard";
import { InputError } from "~/server/input";
import { platform } from "~/server/platform";

const readJson = (request: Request) =>
  request.json().catch(() => {
    throw new InputError("The request body must be JSON.");
  });

export const Route = createFileRoute("/api/v1/projects/$id/import")({
  server: {
    handlers: {
      POST: guardedKeyRoute("file.import", async ({ request, project }) =>
        Response.json(
          await importFile(
            platform.db,
            project,
            await readJson(request),
            new URL(request.url).searchParams,
            new Date(),
          ),
        ),
      ),
    },
  },
});
