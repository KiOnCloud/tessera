import { createFileRoute } from "@tanstack/react-router";
import { changeFinding } from "~/server/api-quality";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { readJson } from "~/server/request-body";

export const Route = createFileRoute("/api/v1/projects/$id/checks/ignored")({
  server: {
    handlers: {
      POST: guardedKeyRoute("check.ignore", async ({ request, project }) =>
        Response.json(
          await changeFinding(platform.db, project, await readJson(request), {
            actorId: null,
            now: new Date(),
          }),
        ),
      ),
    },
  },
});
