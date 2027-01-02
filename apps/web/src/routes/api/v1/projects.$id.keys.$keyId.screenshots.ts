import { createFileRoute } from "@tanstack/react-router";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { addScreenshot, listScreenshots } from "~/server/repo/screenshots";
import { readUpload } from "~/server/screenshots";

export const Route = createFileRoute("/api/v1/projects/$id/keys/$keyId/screenshots")({
  server: {
    handlers: {
      GET: guardedKeyRoute("screenshot.list", async ({ project, params }) =>
        Response.json({
          screenshots: await listScreenshots(platform.db, project, params.keyId ?? ""),
        }),
      ),
      POST: guardedKeyRoute("screenshot.update", async ({ request, project, params, by }) =>
        Response.json(
          await addScreenshot(platform, project, params.keyId ?? "", await readUpload(request), by),
          { status: 201 },
        ),
      ),
    },
  },
});
