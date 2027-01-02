import { createFileRoute } from "@tanstack/react-router";
import { connectDeps } from "~/server/connect/deps";
import { askToConnect } from "~/server/connect/oauth";
import { publicRoute } from "~/server/guard";

export const Route = createFileRoute("/oauth/authorize")({
  server: {
    handlers: {
      GET: publicRoute(
        "an app sends a person here, who signs in to decide",
        async ({ request }) => {
          const asked = await askToConnect(
            connectDeps(request.headers),
            new URL(request.url).searchParams,
          );
          return new Response(null, {
            status: 302,
            headers: {
              location: `/connect?${new URLSearchParams(asked)}`,
              "cache-control": "no-store",
              "referrer-policy": "no-referrer",
            },
          });
        },
      ),
    },
  },
});
