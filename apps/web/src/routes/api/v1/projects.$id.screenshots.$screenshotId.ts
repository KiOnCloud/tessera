import { createFileRoute } from "@tanstack/react-router";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { deleteScreenshot, readScreenshot } from "~/server/repo/screenshots";
import { pictureResponse } from "~/server/screenshots";

export const Route = createFileRoute("/api/v1/projects/$id/screenshots/$screenshotId")({
  server: {
    handlers: {
      GET: guardedKeyRoute("screenshot.list", async ({ project, params }) =>
        pictureResponse(await readScreenshot(platform, project, params.screenshotId ?? "")),
      ),
      DELETE: guardedKeyRoute("screenshot.update", async ({ project, params }) => {
        await deleteScreenshot(platform, project, params.screenshotId ?? "");
        return new Response(null, { status: 204 });
      }),
    },
  },
});
