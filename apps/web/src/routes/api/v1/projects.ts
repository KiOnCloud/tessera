import { createFileRoute } from "@tanstack/react-router";
import { readProjects } from "~/server/api-personal";
import { guardedCallerRoute } from "~/server/guard";
import { platform } from "~/server/platform";

export const Route = createFileRoute("/api/v1/projects")({
  server: {
    handlers: {
      GET: guardedCallerRoute("project.list", async ({ caller }) =>
        Response.json(await readProjects(platform.db, caller)),
      ),
    },
  },
});
