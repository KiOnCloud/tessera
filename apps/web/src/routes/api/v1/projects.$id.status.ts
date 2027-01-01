import { createFileRoute } from "@tanstack/react-router";
import { readStatus } from "~/server/api-v1";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";

export const Route = createFileRoute("/api/v1/projects/$id/status")({
  server: {
    handlers: {
      GET: guardedKeyRoute("project.status", async ({ project }) =>
        Response.json(await readStatus(platform.db, project)),
      ),
    },
  },
});
