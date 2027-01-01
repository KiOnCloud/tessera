import { createFileRoute } from "@tanstack/react-router";
import { connectDeps } from "~/server/connect/deps";
import { startLogin } from "~/server/connect/device";
import { answeringApi, publicRoute } from "~/server/guard";
import { readJson } from "~/server/request-body";

export const Route = createFileRoute("/api/v1/login/start")({
  server: {
    handlers: {
      POST: publicRoute("starts a login that a signed-in person has to approve", ({ request }) =>
        answeringApi(async () =>
          Response.json(await startLogin(connectDeps(request.headers), await readJson(request)), {
            headers: { "cache-control": "no-store" },
          }),
        ),
      ),
    },
  },
});
