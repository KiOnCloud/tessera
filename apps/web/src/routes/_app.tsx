import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { NavRail } from "~/components/app/nav-rail";
import { TopNav } from "~/components/app/top-nav";
import { getAppContext } from "~/server/functions/account";

const workspaceSetupPath = "/workspaces/new";

export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ location }) => {
    const app = await getAppContext();
    if (app === null) {
      throw redirect({ to: "/sign-in", search: { next: location.href } });
    }
    if (app.active === null && location.pathname !== workspaceSetupPath) {
      throw redirect({ to: workspaceSetupPath });
    }
    return { app };
  },
  component: AppShell,
});

function AppShell() {
  const { app } = Route.useRouteContext();
  return (
    <div className="app-shell">
      <NavRail app={app} />
      <div className="app-main">
        <TopNav app={app} />
        <Outlet />
      </div>
    </div>
  );
}
