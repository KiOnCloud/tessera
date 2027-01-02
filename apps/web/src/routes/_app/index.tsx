import { createFileRoute, Link } from "@tanstack/react-router";
import { LanguageChips } from "~/components/team/language-chips";
import { RichText } from "~/components/ui/rich-text";
import { useText } from "~/hooks/use-text";
import { can } from "~/server/authz";

export const Route = createFileRoute("/_app/")({
  component: WorkspaceHome,
});

function WorkspaceHome() {
  const t = useText();
  const { app } = Route.useRouteContext();
  const workspace = app.workspaces.find((entry) => entry.id === app.active?.workspaceId);
  const canCreate = app.active !== null && can(app.active.role, "project.create");

  return (
    <main className="page">
      <div className="page-heading">
        <h1>{workspace?.name}</h1>
        {canCreate ? (
          <Link to="/projects/new" className="btn btn-primary">
            {t("projects.new")}
          </Link>
        ) : null}
      </div>
      <p className="page-lead">
        {app.active === null
          ? null
          : t("workspace.signedInAs", {
              email: app.user.email,
              role: { key: `roleName.${app.active.role}` },
            })}
      </p>

      <section aria-labelledby="projects-heading">
        <h2 id="projects-heading" className="section-title">
          {t("nav.projects")}
        </h2>
        {app.projects.length === 0 ? (
          <p className="card muted">
            {canCreate ? t("projects.emptyMayCreate") : t("projects.emptyMayNotCreate")}
          </p>
        ) : (
          <ul className="project-list">
            {app.projects.map((project) => (
              <li key={project.id}>
                <Link to="/p/$slug" params={{ slug: project.slug }} className="project-card">
                  <span className="row-title">{project.name}</span>
                  <span className="muted">
                    <RichText
                      id="projects.source"
                      values={{ lang: project.sourceLang }}
                      parts={{ code: (text) => <code>{text}</code> }}
                    />
                  </span>
                  <LanguageChips languages={project.languages} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
