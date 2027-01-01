import { createFileRoute } from "@tanstack/react-router";
import { connectDeps } from "~/server/connect/deps";
import { collectLogin } from "~/server/connect/device";
import { answeringApi, publicRoute } from "~/server/guard";
import { readJson } from "~/server/request-body";

export const Route = createFileRoute("/api/v1/login/collect")({
  server: {
    handlers: {
      POST: publicRoute("gives the token of an approved login to who started it", ({ request }) =>
        answeringApi(async () =>
          Response.json(await collectLogin(connectDeps(request.headers), await readJson(request)), {
            headers: { "cache-control": "no-store" },
          }),
        ),
      ),
    },
  },
});
