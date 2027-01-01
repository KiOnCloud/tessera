import { createFileRoute } from "@tanstack/react-router";
import { answerSignInReturn } from "~/server/auth-endpoints";
import { publicRoute } from "~/server/guard";
import { auth } from "~/server/request";

const reason =
  "Google and GitHub send people back here, and Better Auth checks the state they bring";

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: publicRoute(reason, async ({ request }) => answerSignInReturn(auth, request)),
      POST: publicRoute(reason, async ({ request }) => answerSignInReturn(auth, request)),
    },
  },
});
