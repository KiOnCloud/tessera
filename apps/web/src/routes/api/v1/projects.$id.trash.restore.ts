import { createFileRoute } from "@tanstack/react-router";
import { bringBack } from "~/server/api-many";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { readJson } from "~/server/request-body";

export const Route = createFileRoute("/api/v1/projects/$id/trash/restore")({
  server: {
    handlers: {
      POST: guardedKeyRoute("key.restore", async ({ request, project }) =>
        Response.json(
          await bringBack(platform.db, project, await readJson(request), {
            actorId: null,
            now: new Date(),
          }),
        ),
      ),
    },
  },
});
