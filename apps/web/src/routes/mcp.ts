import { createFileRoute } from "@tanstack/react-router";
import { announceChange, guardedAgentRoute, publicRoute } from "~/server/guard";
import { openDesk } from "~/server/mcp/desk";
import { answerMcp, onlyPost } from "~/server/mcp/protocol";
import { platform } from "~/server/platform";
import { siteOrigin } from "~/server/request";

const SAYS_TO_POST = "says that this address takes POST, and nothing else";

export const Route = createFileRoute("/mcp")({
  server: {
    handlers: {
      GET: publicRoute(SAYS_TO_POST, async () => onlyPost()),
      DELETE: publicRoute(SAYS_TO_POST, async () => onlyPost()),
      POST: guardedAgentRoute(async ({ request, caller, body }) => {
        const origin = siteOrigin();
        const desk = openDesk(
          {
            db: platform.db,
            storage: platform.storage,
            origin,
            emailOrigin: platform.mailer === null ? null : origin,
            ai: platform.env.ai,
            clock: () => new Date(),
            afterChange: announceChange,
          },
          caller,
        );
        return answerMcp(desk, body, request.headers);
      }),
    },
  },
});
