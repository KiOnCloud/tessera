import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import { ExportOptions } from "~/components/files/export-options";
import { ImportCard } from "~/components/files/import-card";
import { useText } from "~/hooks/use-text";
import { allows } from "~/server/authz";
import { listNamespacesFn } from "~/server/functions/strings";

const projectRoute = getRouteApi("/_app/p/$slug");

export const Route = createFileRoute("/_app/p/$slug/files")({
  loader: async ({ params }) => ({
    namespaces: (await listNamespacesFn({ data: { slug: params.slug } })).map(
      ({ namespace }) => namespace,
    ),
  }),
  component: FilesPage,
});

function FilesPage() {
  const t = useText();
  const { project, access } = projectRoute.useLoaderData();
  const { namespaces } = Route.useLoaderData();
  if (!allows(access, "edit")) {
    return (
      <section className="card" aria-labelledby="files-heading">
        <h2 id="files-heading">{t("nav.files")}</h2>
        <p className="muted">{t("files.onlyManagers")}</p>
      </section>
    );
  }
  return (
    <>
      <ImportCard project={project} namespaces={namespaces} />
      <ExportOptions project={project} namespaces={namespaces} />
    </>
  );
}
