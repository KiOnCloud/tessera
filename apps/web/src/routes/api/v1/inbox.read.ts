import { createFileRoute } from "@tanstack/react-router";
import { markInboxRead, requirePerson } from "~/server/api-personal";
import { guardedCallerRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { readJson } from "~/server/request-body";

export const Route = createFileRoute("/api/v1/inbox/read")({
  server: {
    handlers: {
      POST: guardedCallerRoute("notification.update", async ({ request, caller, now }) =>
        Response.json(
          await markInboxRead(platform.db, requirePerson(caller), await readJson(request), now),
        ),
      ),
    },
  },
});
