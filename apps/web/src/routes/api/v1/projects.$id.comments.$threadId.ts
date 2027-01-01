import { createFileRoute } from "@tanstack/react-router";
import { openOrClose } from "~/server/api-comments";
import { guardedKeyRoute } from "~/server/guard";
import { readJson } from "~/server/request-body";
import { talkAs } from "~/server/talk-as";

export const Route = createFileRoute("/api/v1/projects/$id/comments/$threadId")({
  server: {
    handlers: {
      PATCH: guardedKeyRoute("comment.write", async ({ request, project, author, params, by }) =>
        Response.json(
          await openOrClose(
            talkAs(project, author),
            params.threadId ?? "",
            await readJson(request),
            by.access,
          ),
        ),
      ),
    },
  },
});
