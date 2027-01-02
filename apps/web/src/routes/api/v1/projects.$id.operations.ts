import { createFileRoute } from "@tanstack/react-router";
import { readOperations } from "~/server/api-many";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";

export const Route = createFileRoute("/api/v1/projects/$id/operations")({
  server: {
    handlers: {
      GET: guardedKeyRoute("operation.list", async ({ project }) =>
        Response.json(await readOperations(platform.db, project, new Date())),
      ),
    },
  },
});
