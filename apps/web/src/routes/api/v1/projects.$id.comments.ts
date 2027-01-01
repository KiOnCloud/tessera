import { createFileRoute } from "@tanstack/react-router";
import { readThreads, saidByKey } from "~/server/api-comments";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { readJson } from "~/server/request-body";
import { talkAs } from "~/server/talk-as";

export const Route = createFileRoute("/api/v1/projects/$id/comments")({
  server: {
    handlers: {
      GET: guardedKeyRoute("comment.list", async ({ request, project }) =>
        Response.json(await readThreads(platform.db, project, new URL(request.url).searchParams)),
      ),
      POST: guardedKeyRoute("comment.write", async ({ request, project, apiKey }) =>
        Response.json(
          await saidByKey(
            talkAs(project, { kind: "key", name: apiKey.name }),
            await readJson(request),
          ),
          { status: 201 },
        ),
      ),
    },
  },
});
