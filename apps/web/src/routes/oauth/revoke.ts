import { createFileRoute } from "@tanstack/react-router";
import { connectDeps } from "~/server/connect/deps";
import { readForm } from "~/server/connect/form";
import { revokeToken } from "~/server/connect/oauth";
import { answeringOAuth, oauthAnswer } from "~/server/connect/oauth-problem";
import { publicRoute } from "~/server/guard";

export const Route = createFileRoute("/oauth/revoke")({
  server: {
    handlers: {
      POST: publicRoute("an app gives its own token back", ({ request }) =>
        answeringOAuth(async () => {
          const form = await readForm(request);
          await revokeToken(connectDeps(request.headers), request.headers, form);
          return oauthAnswer({});
        }),
      ),
    },
  },
});
