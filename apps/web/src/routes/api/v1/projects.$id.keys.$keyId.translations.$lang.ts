import { createFileRoute } from "@tanstack/react-router";
import { writeTranslation } from "~/server/api-keys";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { readJson } from "~/server/request-body";

export const Route = createFileRoute("/api/v1/projects/$id/keys/$keyId/translations/$lang")({
  server: {
    handlers: {
      PUT: guardedKeyRoute("translation.save", async ({ request, project, params }) =>
        Response.json(
          await writeTranslation(
            platform.db,
            project,
            { keyId: params.keyId ?? "", lang: params.lang ?? "" },
            await readJson(request),
            { actorId: null, now: new Date() },
          ),
        ),
      ),
    },
  },
});
