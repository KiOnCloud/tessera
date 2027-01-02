import { createFileRoute } from "@tanstack/react-router";
import { readKeptVersions } from "~/server/api-publications";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";

export const Route = createFileRoute("/api/v1/projects/$id/publications/$publicationId/versions")({
  server: {
    handlers: {
      GET: guardedKeyRoute("publication.list", async ({ project, params }) =>
        Response.json(await readKeptVersions(platform, project, params.publicationId ?? "")),
      ),
    },
  },
});
