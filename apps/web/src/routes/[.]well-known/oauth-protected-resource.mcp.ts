import { createFileRoute } from "@tanstack/react-router";
import { agentAddress, describeResource } from "~/server/connect/oauth";
import { publicRoute } from "~/server/guard";
import { siteOrigin } from "~/server/request";

export const Route = createFileRoute("/.well-known/oauth-protected-resource/mcp")({
  server: {
    handlers: {
      GET: publicRoute("tells an app how to ask for access", async () =>
        Response.json(describeResource(siteOrigin(), agentAddress(siteOrigin()))),
      ),
    },
  },
});
