import { createServerFn } from "@tanstack/react-start";
import { guarded } from "../guard";
import { fields, text } from "../input";
import { runJobsSoon } from "../jobs/due";
import { platform } from "../platform";
import { deleteWorkspace } from "../repo/deletion";
import { team } from "../request";
import { acceptInvite, createWorkspace, switchWorkspace } from "../team";

export const createWorkspaceFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ name: text(fields(input).name, "field.workspaceName", 80) }))
  .handler(
    guarded("workspace.create", ({ data, headers }) => createWorkspace(team, headers, data.name)),
  );

export const switchWorkspaceFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({
    workspaceId: text(fields(input).workspaceId, "field.workspace"),
  }))
  .handler(
    guarded("workspace.switch", ({ data, headers, user }) =>
      switchWorkspace(team, headers, user, data.workspaceId),
    ),
  );

export const deleteWorkspaceFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ name: text(fields(input).name, "field.workspaceName", 80) }))
  .handler(
    guarded("workspace.delete", async ({ data, membership }) => {
      await deleteWorkspace(platform.db, membership.workspaceId, data.name, new Date());
      runJobsSoon();
    }),
  );

export const acceptInviteFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ token: text(fields(input).token, "field.inviteLink") }))
  .handler(
    guarded("invitation.accept", ({ data, headers, user }) =>
      acceptInvite(team, headers, user, data.token, new Date()),
    ),
  );
