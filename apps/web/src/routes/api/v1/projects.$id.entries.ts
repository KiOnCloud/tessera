import { createFileRoute } from "@tanstack/react-router";
import { readEntriesOf } from "~/server/api-v1";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";

export const Route = createFileRoute("/api/v1/projects/$id/entries")({
  server: {
    handlers: {
      GET: guardedKeyRoute("file.export", async ({ request, project }) =>
        Response.json(await readEntriesOf(platform.db, project, new URL(request.url).searchParams)),
      ),
    },
  },
});
