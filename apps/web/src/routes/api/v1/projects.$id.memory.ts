import { createFileRoute } from "@tanstack/react-router";
import { MEMORY_PARTS_HEADER } from "@tessera/core/api";
import { memoryImportOf, memoryPartOf } from "~/server/api-v1";
import { tmxDownload } from "~/server/export-download";
import { guardedKeyRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { exportMemory, importMemory } from "~/server/repo/memory";
import { readJson } from "~/server/request-body";

export const Route = createFileRoute("/api/v1/projects/$id/memory")({
  server: {
    handlers: {
      GET: guardedKeyRoute("memory.export", async ({ request, project }) => {
        const part = memoryPartOf(new URL(request.url).searchParams);
        const file = await exportMemory(platform.db, project, part);
        return tmxDownload(file, { [MEMORY_PARTS_HEADER]: String(file.parts) });
      }),
      POST: guardedKeyRoute("memory.update", async ({ request, project }) =>
        Response.json(
          await importMemory(
            platform.db,
            project,
            memoryImportOf(await readJson(request)),
            new Date(),
          ),
        ),
      ),
    },
  },
});
