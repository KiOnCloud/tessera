import { createFileRoute } from "@tanstack/react-router";
import { guardedProjectRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { addScreenshot } from "~/server/repo/screenshots";
import { readUpload } from "~/server/screenshots";

export const Route = createFileRoute("/api/p/$slug/keys/$keyId/screenshots")({
  server: {
    handlers: {
      POST: guardedProjectRoute("screenshot.update", async ({ request, params, project, user }) =>
        Response.json(
          await addScreenshot(platform, project, params.keyId ?? "", await readUpload(request), {
            actorId: user.id,
            now: new Date(),
          }),
          { status: 201 },
        ),
      ),
    },
  },
});
