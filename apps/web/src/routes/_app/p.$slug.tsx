import { createFileRoute, type ErrorComponentProps, Link, Outlet } from "@tanstack/react-router";
import { getProjectFn } from "~/server/functions/projects";

export const Route = createFileRoute("/_app/p/$slug")({
  loader: ({ params }) => getProjectFn({ data: { slug: params.slug } }),
  component: ProjectLayout,
  errorComponent: ProjectUnavailable,
});

function ProjectLayout() {
  const { project } = Route.useLoaderData();

  return (
    <main className="page">
      <div className="page-heading">
        <h1>{project.name}</h1>
      </div>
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
