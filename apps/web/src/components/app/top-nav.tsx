import { Link, useNavigate } from "@tanstack/react-router";
import { Button } from "~/components/ui/button";
import type { AppContext } from "~/server/functions/account";
import { signOut } from "~/server/functions/account";
import { BrandMark } from "./brand-mark";
import { ProjectPicker } from "./project-picker";
import { WorkspaceSwitcher } from "./workspace-switcher";

export function TopNav({ app }: { app: AppContext }) {
  const navigate = useNavigate();

  const leave = async () => {
    await signOut();
    await navigate({ to: "/sign-in" });
  };

  return (
    <header className="top-nav">
      <Link to="/" className="brand">
        <BrandMark />
        Tessera
      </Link>
      <WorkspaceSwitcher
        workspaces={app.workspaces}
        activeWorkspaceId={app.active?.workspaceId ?? null}
      />
      <ProjectPicker projects={app.projects} />
      <nav className="nav-links" aria-label="Main">
        {app.active ? (
          <Link to="/team" activeProps={{ "aria-current": "page" }}>
            Team
          </Link>
        ) : null}
      </nav>
      <div className="top-nav-account">
        <span className="top-nav-user">{app.user.name}</span>
        <Button onClick={leave}>Sign out</Button>
      </div>
    </header>
  );
}
