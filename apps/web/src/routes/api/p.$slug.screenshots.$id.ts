import { createFileRoute } from "@tanstack/react-router";
import { guardedProjectRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { readScreenshot } from "~/server/repo/screenshots";
import { pictureResponse } from "~/server/screenshots";

export const Route = createFileRoute("/api/p/$slug/screenshots/$id")({
  server: {
    handlers: {
      GET: guardedProjectRoute("screenshot.list", async ({ params, project }) =>
        pictureResponse(await readScreenshot(platform, project, params.id ?? "")),
      ),
    },
  },
});
