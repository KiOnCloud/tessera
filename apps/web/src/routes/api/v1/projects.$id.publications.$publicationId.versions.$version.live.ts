import { createFileRoute } from "@tanstack/react-router";
import { bringVersionBack } from "~/server/api-publications";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { siteOrigin } from "~/server/request";

export const Route = createFileRoute(
  "/api/v1/projects/$id/publications/$publicationId/versions/$version/live",
)({
  server: {
    handlers: {
      POST: guardedKeyRoute("publication.publish", async ({ project, params, by }) =>
        Response.json(
          await bringVersionBack(
            { ...platform, origin: siteOrigin() },
            project,
            { id: params.publicationId ?? "", version: Number(params.version) },
            by,
          ),
        ),
      ),
    },
  },
});
