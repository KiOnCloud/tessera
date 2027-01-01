import { createFileRoute } from "@tanstack/react-router";
import { connectDeps } from "~/server/connect/deps";
import { readDetails } from "~/server/connect/form";
import { registerClient } from "~/server/connect/oauth";
import { answeringOAuth, oauthAnswer } from "~/server/connect/oauth-problem";
import { publicRoute } from "~/server/guard";

export const Route = createFileRoute("/oauth/register")({
  server: {
    handlers: {
      POST: publicRoute("an app makes itself known; it gets no access by it", ({ request }) =>
        answeringOAuth(async () =>
          oauthAnswer(
            await registerClient(connectDeps(request.headers), await readDetails(request)),
            201,
          ),
        ),
      ),
    },
  },
});
