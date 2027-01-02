import { createFileRoute } from "@tanstack/react-router";
import { deleteForGood } from "~/server/api-many";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { readJson } from "~/server/request-body";

export const Route = createFileRoute("/api/v1/projects/$id/trash/purge")({
  server: {
    handlers: {
      POST: guardedKeyRoute("key.purge", async ({ request, project }) =>
        Response.json(await deleteForGood(platform.db, project, await readJson(request))),
      ),
    },
  },
});
