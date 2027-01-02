import { createFileRoute } from "@tanstack/react-router";
import { readVersions } from "~/server/api-keys";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";

export const Route = createFileRoute("/api/v1/projects/$id/keys/$keyId/translations/$lang/history")(
  {
    server: {
      handlers: {
        GET: guardedKeyRoute("string.list", async ({ project, params }) =>
          Response.json(
            await readVersions(platform.db, project, {
              keyId: params.keyId ?? "",
              lang: params.lang ?? "",
            }),
          ),
        ),
      },
    },
  },
);
