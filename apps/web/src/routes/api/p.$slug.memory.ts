import { createFileRoute } from "@tanstack/react-router";
import { tmxDownload, zipDownload } from "~/server/export-download";
import { guardedProjectRoute } from "~/server/guard";
import { platform } from "~/server/platform";
import { exportMemory } from "~/server/repo/memory";

export const Route = createFileRoute("/api/p/$slug/memory")({
  server: {
    handlers: {
      GET: guardedProjectRoute("memory.export", async ({ project }) => {
        const first = await exportMemory(platform.db, project, 1);
        if (first.parts === 1) return tmxDownload(first);
        const files = [first];
        for (let part = 2; part <= first.parts; part += 1) {
          files.push(await exportMemory(platform.db, project, part));
        }
        return zipDownload(
          files.map(({ name, text }) => ({ name, data: text })),
          `${project.slug}-memory.zip`,
        );
      }),
    },
  },
});
