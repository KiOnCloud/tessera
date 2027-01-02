import { useNavigate, useRouter } from "@tanstack/react-router";
import { useText } from "~/hooks/use-text";
import { switchWorkspaceFn } from "~/server/functions/workspaces";
import type { WorkspaceSummary } from "~/server/repo/members";

type WorkspaceSwitcherProps = {
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string | null;
};

const newWorkspace = "__new__";

export function WorkspaceSwitcher({ workspaces, activeWorkspaceId }: WorkspaceSwitcherProps) {
  const t = useText();
  const router = useRouter();
  const navigate = useNavigate();

  const choose = async (value: string) => {
    if (value === newWorkspace) {
      await navigate({ to: "/workspaces/new" });
      return;
    }
    await switchWorkspaceFn({ data: { workspaceId: value } });
    await router.invalidate();
  };

  return (
    <label className="workspace-switcher">
      <span className="visually-hidden">{t("nav.workspace")}</span>
      <select value={activeWorkspaceId ?? ""} onChange={(event) => choose(event.target.value)}>
        {activeWorkspaceId === null ? <option value="">{t("nav.noWorkspace")}</option> : null}
        {workspaces.map((workspace) => (
          <option key={workspace.id} value={workspace.id}>
            {workspace.name}
          </option>
        ))}
        <option value={newWorkspace}>{t("nav.newWorkspace")}</option>
      </select>
    </label>
  );
}
