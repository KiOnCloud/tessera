import { createFileRoute } from "@tanstack/react-router";
import { connectDeps } from "~/server/connect/deps";
import { readForm } from "~/server/connect/form";
import { exchangeForTokens } from "~/server/connect/oauth";
import { answeringOAuth, oauthAnswer } from "~/server/connect/oauth-problem";
import { publicRoute } from "~/server/guard";

export const Route = createFileRoute("/oauth/token")({
  server: {
    handlers: {
      POST: publicRoute("an app proves itself with a code a person approved", ({ request }) =>
        answeringOAuth(async () =>
          oauthAnswer(
            await exchangeForTokens(
              connectDeps(request.headers),
              request.headers,
              await readForm(request),
            ),
          ),
        ),
      ),
    },
  },
});
