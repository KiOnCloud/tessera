import { createFileRoute } from "@tanstack/react-router";
import { replaceTerm } from "~/server/api-quality";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { deleteTerm } from "~/server/repo/glossary";
import { readJson } from "~/server/request-body";

export const Route = createFileRoute("/api/v1/projects/$id/glossary/$termId")({
  server: {
    handlers: {
      PUT: guardedKeyRoute("glossary.update", async ({ request, project, params }) =>
        Response.json(
          await replaceTerm(platform.db, project, params.termId ?? "", await readJson(request)),
        ),
      ),
      DELETE: guardedKeyRoute("glossary.update", async ({ project, params }) => {
        await deleteTerm(platform.db, project, params.termId ?? "");
        return new Response(null, { status: 204 });
      }),
    },
  },
});
