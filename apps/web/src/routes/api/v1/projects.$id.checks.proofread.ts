import { createFileRoute } from "@tanstack/react-router";
import { proofreadTexts } from "~/server/api-quality";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { readJson } from "~/server/request-body";

export const Route = createFileRoute("/api/v1/projects/$id/checks/proofread")({
  server: {
    handlers: {
      POST: guardedKeyRoute("translation.proofread", async ({ request, project, by }) =>
        Response.json(
          await proofreadTexts(
            { db: platform.db, ai: platform.env.ai },
            project,
            await readJson(request),
            by,
          ),
        ),
      ),
    },
  },
});
