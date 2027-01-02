import { createFileRoute } from "@tanstack/react-router";
import { requirePerson } from "~/server/api-personal";
import { guardedCallerRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { endConnection } from "~/server/repo/connections";

export const Route = createFileRoute("/api/v1/login/end")({
  server: {
    handlers: {
      POST: guardedCallerRoute("connection.end", async ({ caller }) => {
        const { userId, id } = requirePerson(caller);
        await endConnection(platform.db, userId, id);
        return Response.json({ ended: true });
      }),
    },
  },
});
