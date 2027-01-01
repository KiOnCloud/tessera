import { createFileRoute } from "@tanstack/react-router";
import { fileDownload, zipDownload } from "~/server/export-download";
import { guardedProjectRoute } from "~/server/guard";
import { language, oneOf, optionalNamespace } from "~/server/input";
import { platform } from "~/server/platform";
import { exportProject } from "~/server/repo/files";

const ALL = "all";

export const Route = createFileRoute("/api/p/$slug/export")({
  server: {
    handlers: {
      GET: guardedProjectRoute("file.export", async ({ request, project }) => {
        const query = new URL(request.url).searchParams;
        const chosen = query.get("lang") ?? ALL;
        const files = await exportProject(platform.db, project, {
          languages:
            chosen === ALL
              ? [project.sourceLang, ...project.languages]
              : [language(chosen, "field.language")],
          onlyApproved: query.get("approved") === "1",
          missing: oneOf(
            query.get("missing") ?? "empty",
            ["empty", "omit"],
            "field.missingTranslations",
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
