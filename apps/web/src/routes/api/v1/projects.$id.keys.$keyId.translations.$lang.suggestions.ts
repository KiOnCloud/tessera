import { createFileRoute } from "@tanstack/react-router";
import { readSuggestions } from "~/server/api-keys";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";

export const Route = createFileRoute(
  "/api/v1/projects/$id/keys/$keyId/translations/$lang/suggestions",
)({
  server: {
    handlers: {
      GET: guardedKeyRoute("memory.suggest", async ({ project, params }) =>
        Response.json(
          await readSuggestions(platform.db, project, {
            keyId: params.keyId ?? "",
            lang: params.lang ?? "",
          }),
        ),
      ),
    },
  },
});
