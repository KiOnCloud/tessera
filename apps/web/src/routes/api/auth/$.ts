import { createFileRoute } from "@tanstack/react-router";
import { publicRoute } from "~/server/guard";
import { auth } from "~/server/request";

const reason = "Better Auth serves its own endpoints and checks the session and role itself";

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: publicRoute(reason, async ({ request }) => auth.handler(request)),
      POST: publicRoute(reason, async ({ request }) => auth.handler(request)),
    },
  },
});
