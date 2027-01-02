import { createFileRoute } from "@tanstack/react-router";
import { readPublications } from "~/server/api-publications";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { siteOrigin } from "~/server/request";

export const Route = createFileRoute("/api/v1/projects/$id/publications")({
  server: {
    handlers: {
      GET: guardedKeyRoute("publication.list", async ({ project }) =>
        Response.json(await readPublications({ ...platform, origin: siteOrigin() }, project)),
      ),
    },
  },
});
