import { createFileRoute } from "@tanstack/react-router";
import { openApiDocument } from "@tessera/core/openapi";
import { publicRoute } from "~/server/guard";
import { siteOrigin } from "~/server/request";

export const Route = createFileRoute("/api/v1/openapi.json")({
  server: {
    handlers: {
      GET: publicRoute("the description of the API holds no project data", async () =>
        Response.json(openApiDocument(siteOrigin())),
      ),
    },
  },
});
