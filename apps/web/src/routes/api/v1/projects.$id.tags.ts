import { createFileRoute } from "@tanstack/react-router";
import { readTagsInUse } from "~/server/api-keys";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";

export const Route = createFileRoute("/api/v1/projects/$id/tags")({
  server: {
    handlers: {
      GET: guardedKeyRoute("string.list", async ({ project }) =>
        Response.json(await readTagsInUse(platform.db, project)),
      ),
    },
  },
});
