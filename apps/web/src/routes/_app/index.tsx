import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/")({
  component: WorkspaceHome,
});

function WorkspaceHome() {
  const { app } = Route.useRouteContext();
  const workspace = app.workspaces.find((entry) => entry.id === app.active?.workspaceId);

  return (
    <main className="page">
      <h1>{workspace?.name}</h1>
      <p className="page-lead">
        You are signed in as {app.user.email} with the {app.active?.role} role.
      </p>
      <p>
        <Link to="/team">See who is on the team</Link>
      </p>
    </main>
  );
}
