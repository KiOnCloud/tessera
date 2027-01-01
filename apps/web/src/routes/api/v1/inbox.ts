import { createFileRoute } from "@tanstack/react-router";
import { readInbox, requirePerson } from "~/server/api-personal";
import { guardedCallerRoute } from "~/server/guard";
import { platform } from "~/server/platform";

export const Route = createFileRoute("/api/v1/inbox")({
  server: {
    handlers: {
      GET: guardedCallerRoute("notification.list", async ({ caller }) =>
        Response.json(await readInbox(platform.db, requirePerson(caller))),
      ),
    },
  },
});
