import { createFileRoute } from "@tanstack/react-router";
import { readInbox, requirePerson } from "~/server/api-personal";
import { guardedCallerRoute } from "~/server/guard";
import { platform } from "~/server/platform";

export const Route = createFileRoute("/api/v1/inbox")({
  server: {
    handlers: {
      GET: guardedCallerRoute("notification.list", async ({ caller, request }) => {
        const unread = new URL(request.url).searchParams.get("unread") === "true";
        return Response.json(await readInbox(platform.db, requirePerson(caller), { unread }));
      }),
    },
  },
});
