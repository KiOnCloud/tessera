import { createFileRoute, type ErrorComponentProps, Link, Outlet } from "@tanstack/react-router";
import { getProjectFn } from "~/server/functions/projects";

export const Route = createFileRoute("/_app/p/$slug")({
  loader: ({ params }) => getProjectFn({ data: { slug: params.slug } }),
  component: ProjectLayout,
  errorComponent: ProjectUnavailable,
});

const current = { "aria-current": "page" } as const;

function ProjectLayout() {
  const { project, canManage } = Route.useLoaderData();
  const params = { slug: project.slug };

  return (
    <main className="page">
      <div className="page-heading">
        <h1>{project.name}</h1>
      </div>
      <nav className="nav-links sub-nav" aria-label="Project">
        <Link to="/p/$slug/strings" params={params} activeProps={current}>
          Strings
        </Link>
        <Link to="/p/$slug/overview" params={params} activeProps={current}>
          Overview
        </Link>
        <Link to="/p/$slug/glossary" params={params} activeProps={current}>
          Glossary
        </Link>
        {canManage ? (
          <Link to="/p/$slug/files" params={params} activeProps={current}>
            Files
          </Link>
        ) : null}
        <Link to="/p/$slug/settings" params={params} activeProps={current}>
          Settings
        </Link>
      </nav>
      <Outlet />
    </main>
  );
}

function ProjectUnavailable({ error }: ErrorComponentProps) {
  return (
    <main className="page page-narrow">
      <h1>Project unavailable</h1>
      <p className="page-lead">
        {error instanceof Error ? error.message : "This project could not be loaded."}
      </p>
      <p>
        <Link to="/">Back to the projects of this workspace</Link>
      </p>
    </main>
  );
}
