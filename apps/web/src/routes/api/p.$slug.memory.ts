import { createFileRoute } from "@tanstack/react-router";
import { tmxDownload, zipDownload } from "~/server/export-download";
import { guardedRoute } from "~/server/guard";
import { text } from "~/server/input";
import { platform } from "~/server/platform";
import { exportMemory } from "~/server/repo/memory";
import { requireProject } from "~/server/repo/projects";

export const Route = createFileRoute("/api/p/$slug/memory")({
  server: {
    handlers: {
      GET: guardedRoute("memory.export", async ({ params, membership }) => {
        const project = await requireProject(
          platform.db,
          membership.workspaceId,
          text(params.slug, "Project", 60),
        );
        const first = await exportMemory(platform.db, project, 1);
        if (first.parts === 1) return tmxDownload(first);
        const files = [first];
        for (let part = 2; part <= first.parts; part += 1) {
          files.push(await exportMemory(platform.db, project, part));
        }
        return zipDownload(files, `${project.slug}-memory.zip`);
      }),
    },
  },
});
