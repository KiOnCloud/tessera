import { createFileRoute } from "@tanstack/react-router";
import { publishTexts } from "~/server/api-publications";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { siteOrigin } from "~/server/request";

export const Route = createFileRoute("/api/v1/projects/$id/publications/$publicationId/publish")({
  server: {
    handlers: {
      POST: guardedKeyRoute("publication.publish", async ({ project, params, by }) =>
        Response.json(
          await publishTexts(
            { ...platform, origin: siteOrigin() },
            project,
            params.publicationId ?? "",
            by,
          ),
        ),
      ),
    },
  },
});
