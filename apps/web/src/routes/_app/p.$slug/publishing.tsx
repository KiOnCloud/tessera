import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import { PublicationsSection } from "~/components/publishing/publications-section";
import { useText } from "~/hooks/use-text";
import { allows } from "~/server/authz";
import { listNamespacesFn } from "~/server/functions/strings";

const projectRoute = getRouteApi("/_app/p/$slug");

export const Route = createFileRoute("/_app/p/$slug/publishing")({
  loader: async ({ params }) => ({
    namespaces: (await listNamespacesFn({ data: { slug: params.slug } })).map(
      ({ namespace }) => namespace,
    ),
  }),
  component: PublishingPage,
});

function PublishingPage() {
  const t = useText();
  const { project, access } = projectRoute.useLoaderData();
  const { namespaces } = Route.useLoaderData();
  if (!allows(access, "edit")) {
    return (
      <section className="card" aria-labelledby="publishing-heading">
        <h2 id="publishing-heading">{t("nav.publishing")}</h2>
        <p className="muted">{t("publishing.onlyEditors")}</p>
      </section>
    );
  }
  return (
    <PublicationsSection
      project={project}
      namespaces={namespaces}
      manages={allows(access, "manage")}
    />
  );
}
