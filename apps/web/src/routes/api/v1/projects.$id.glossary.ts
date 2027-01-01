import { createFileRoute } from "@tanstack/react-router";
import { addTerm, readGlossary } from "~/server/api-quality";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { readJson } from "~/server/request-body";

export const Route = createFileRoute("/api/v1/projects/$id/glossary")({
  server: {
    handlers: {
      GET: guardedKeyRoute("glossary.list", async ({ project }) =>
        Response.json(await readGlossary(platform.db, project)),
      ),
      POST: guardedKeyRoute("glossary.update", async ({ request, project }) =>
        Response.json(await addTerm(platform.db, project, await readJson(request)), {
          status: 201,
        }),
      ),
    },
  },
});
