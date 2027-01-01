import { createFileRoute } from "@tanstack/react-router";
import { fileDownload, zipDownload } from "~/server/export-download";
import { guardedRoute } from "~/server/guard";
import { language, oneOf, optionalNamespace, text } from "~/server/input";
import { platform } from "~/server/platform";
import { exportProject } from "~/server/repo/files";
import { requireProject } from "~/server/repo/projects";

const ALL = "all";

export const Route = createFileRoute("/api/p/$slug/export")({
  server: {
    handlers: {
      GET: guardedRoute("file.export", async ({ request, params, membership }) => {
        const query = new URL(request.url).searchParams;
        const project = await requireProject(
          platform.db,
          membership.workspaceId,
          text(params.slug, "Project", 60),
        );
        const chosen = query.get("lang") ?? ALL;
        const files = await exportProject(platform.db, project, {
          languages:
            chosen === ALL
              ? [project.sourceLang, ...project.languages]
              : [language(chosen, "Language")],
          onlyApproved: query.get("approved") === "1",
          missing: oneOf(
            query.get("missing") ?? "empty",
            ["empty", "omit"],
            "Missing translations",
          ),
          namespace: optionalNamespace(query.get("namespace")),
        });
        const [only] = files;
        return files.length === 1 && chosen !== ALL && only !== undefined
          ? fileDownload(only)
          : zipDownload(files, `${project.slug}.zip`);
      }),
    },
  },
});
