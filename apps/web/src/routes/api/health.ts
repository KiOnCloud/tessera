import { createFileRoute } from "@tanstack/react-router";
import { publicRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { recordHealthCheck } from "~/server/repo/app-meta";
import { countFailedJobs } from "~/server/repo/jobs";

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: publicRoute("uptime probes call this without a session", async () => {
        const health = await recordHealthCheck(platform.db, new Date());
        return Response.json({
          ok: true,
          runtime: platform.env.runtime,
          ...health,
          failedJobs: await countFailedJobs(platform.db),
        });
      }),
    },
  },
});
