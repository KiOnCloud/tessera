import { Link, useNavigate } from "@tanstack/react-router";
import { Button } from "~/components/ui/button";
import { useText } from "~/hooks/use-text";
import type { AppContext } from "~/server/functions/account";
import { signOut } from "~/server/functions/account";
import { Bell } from "./bell";
import { LanguageSelect } from "./language-select";
import { ProjectPicker } from "./project-picker";
import { ThemeToggle } from "./theme-toggle";
import { WorkspaceSwitcher } from "./workspace-switcher";

export function TopNav({ app }: { app: AppContext }) {
  const t = useText();
  const navigate = useNavigate();

  const leave = async () => {
    await signOut();
    await navigate({ to: "/sign-in" });
  };

  return (
    <header className="top-nav">
      <WorkspaceSwitcher
        workspaces={app.workspaces}
        activeWorkspaceId={app.active?.workspaceId ?? null}
      />
      <ProjectPicker projects={app.projects} />
      <div className="top-nav-account">
        <Bell />
        <LanguageSelect />
        <ThemeToggle />
        <Link to="/account" className="top-nav-user">
          {app.user.name}
        </Link>
        <Button onClick={leave}>{t("nav.signOut")}</Button>
      </div>
    </header>
  );
}
