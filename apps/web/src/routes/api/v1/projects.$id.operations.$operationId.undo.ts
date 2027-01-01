import { createFileRoute } from "@tanstack/react-router";
import { undoByKey } from "~/server/api-many";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";

export const Route = createFileRoute("/api/v1/projects/$id/operations/$operationId/undo")({
  server: {
    handlers: {
      POST: guardedKeyRoute("operation.undo", async ({ project, params }) =>
        Response.json(
          await undoByKey(platform.db, project, params.operationId ?? "", {
            actorId: null,
            now: new Date(),
          }),
        ),
      ),
    },
  },
});
