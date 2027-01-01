import { createFileRoute } from "@tanstack/react-router";
import { undoChange } from "~/server/api-many";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";

export const Route = createFileRoute("/api/v1/projects/$id/operations/$operationId/undo")({
  server: {
    handlers: {
      POST: guardedKeyRoute("operation.undo", async ({ project, params, by }) =>
        Response.json(await undoChange(platform.db, project, params.operationId ?? "", by)),
      ),
    },
  },
});
