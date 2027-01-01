import { createFileRoute } from "@tanstack/react-router";
import { openedByKey } from "~/server/api-comments";
import { guardedKeyRoute } from "~/server/guard";
import { readJson } from "~/server/request-body";
import { talkAs } from "~/server/talk-as";

export const Route = createFileRoute("/api/v1/projects/$id/comments/$threadId")({
  server: {
    handlers: {
      PATCH: guardedKeyRoute("comment.write", async ({ request, project, apiKey, params }) =>
        Response.json(
          await openedByKey(
            talkAs(project, { kind: "key", name: apiKey.name }),
            params.threadId ?? "",
            await readJson(request),
          ),
        ),
      ),
    },
  },
});
