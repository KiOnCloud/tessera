import { createFileRoute } from "@tanstack/react-router";
import { readTrash } from "~/server/api-many";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";

export const Route = createFileRoute("/api/v1/projects/$id/trash")({
  server: {
    handlers: {
      GET: guardedKeyRoute("operation.list", async ({ project }) =>
        Response.json(await readTrash(platform.db, project)),
      ),
    },
  },
});
