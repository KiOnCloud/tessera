import { createFileRoute } from "@tanstack/react-router";
import { changeKey, readKey } from "~/server/api-keys";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { deleteKey } from "~/server/repo/strings";
import { readJson } from "~/server/request-body";

export const Route = createFileRoute("/api/v1/projects/$id/keys/$keyId")({
  server: {
    handlers: {
      GET: guardedKeyRoute("string.list", async ({ project, params }) =>
        Response.json(await readKey(platform.db, project, params.keyId ?? "")),
      ),
      PATCH: guardedKeyRoute("key.update", async ({ request, project, params }) =>
        Response.json(
          await changeKey(platform.db, project, params.keyId ?? "", await readJson(request), {
            actorId: null,
            now: new Date(),
          }),
        ),
      ),
      DELETE: guardedKeyRoute("key.delete", async ({ project, params }) => {
        await deleteKey(platform.db, project, params.keyId ?? "", null, new Date());
        return new Response(null, { status: 204 });
      }),
    },
  },
});
