import { createFileRoute } from "@tanstack/react-router";
import { changeMany, changesKeys } from "~/server/api-many";
import { authorizeKey } from "~/server/authz";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { readJson } from "~/server/request-body";

export const Route = createFileRoute("/api/v1/projects/$id/bulk")({
  server: {
    handlers: {
      POST: guardedKeyRoute("translation.bulk", async ({ request, project, scopes }) => {
        const body = await readJson(request);
        if (changesKeys(body)) authorizeKey("key.bulk", scopes);
        return Response.json(
          await changeMany(platform.db, project, body, { actorId: null, now: new Date() }),
        );
      }),
    },
  },
});
