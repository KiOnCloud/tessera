import { createFileRoute } from "@tanstack/react-router";
import { platform } from "~/server/platform";
import { recordHealthCheck } from "~/server/repo/app-meta";

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        const health = await recordHealthCheck(platform.db, new Date());
        return Response.json({ ok: true, runtime: platform.env.runtime, ...health });
      },
    },
  },
});
