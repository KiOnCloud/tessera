import { createFileRoute, Link } from "@tanstack/react-router";
import { LanguageChips } from "~/components/team/language-chips";
import { can } from "~/server/authz";

export const Route = createFileRoute("/_app/")({
  component: WorkspaceHome,
});

function WorkspaceHome() {
  const { app } = Route.useRouteContext();
  const workspace = app.workspaces.find((entry) => entry.id === app.active?.workspaceId);
  const canCreate = app.active !== null && can(app.active.role, "project.create");

  return (
    <main className="page">
      <div className="page-heading">
        <h1>{workspace?.name}</h1>
        {canCreate ? (
          <Link to="/projects/new" className="btn btn-primary">
            New project
          </Link>
        ) : null}
      </div>
      <p className="page-lead">
        You are signed in as {app.user.email} with the {app.active?.role} role.
      </p>

      <section aria-labelledby="projects-heading">
        <h2 id="projects-heading" className="section-title">
          Projects
        </h2>
        {app.projects.length === 0 ? (
          <p className="card muted">
            {canCreate
              ? "This workspace has no project yet. Create one to start adding keys."
              : "This workspace has no project yet. An owner or developer can create one."}
          </p>
        ) : (
          <ul className="project-list">
            {app.projects.map((project) => (
              <li key={project.id}>
                <Link to="/p/$slug" params={{ slug: project.slug }} className="project-card">
                  <span className="row-title">{project.name}</span>
                  <span className="muted">
                    Source <code>{project.sourceLang}</code>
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
