import { createFileRoute } from "@tanstack/react-router";
import { readFindings } from "~/server/api-v1";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";

export const Route = createFileRoute("/api/v1/projects/$id/checks")({
  server: {
    handlers: {
      GET: guardedKeyRoute("check.list", async ({ request, project }) =>
        Response.json(await readFindings(platform.db, project, new URL(request.url).searchParams)),
      ),
    },
  },
});
