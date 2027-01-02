import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import { PublicationsSection } from "~/components/publishing/publications-section";
import { WebsitesSection } from "~/components/publishing/websites-section";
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
  const manages = allows(access, "manage");
  return (
    <>
      <PublicationsSection project={project} namespaces={namespaces} manages={manages} />
      <WebsitesSection slug={project.slug} manages={manages} />
    </>
  );
}
