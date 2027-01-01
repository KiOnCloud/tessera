import { createFileRoute } from "@tanstack/react-router";
import { addKey, readKeys } from "~/server/api-keys";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { readJson } from "~/server/request-body";

export const Route = createFileRoute("/api/v1/projects/$id/keys")({
  server: {
    handlers: {
      GET: guardedKeyRoute("string.list", async ({ request, project }) =>
        Response.json(await readKeys(platform.db, project, new URL(request.url).searchParams)),
      ),
      POST: guardedKeyRoute("key.create", async ({ request, project }) =>
        Response.json(
          await addKey(platform.db, project, await readJson(request), {
            actorId: null,
            now: new Date(),
          }),
          { status: 201 },
        ),
      ),
    },
  },
});
