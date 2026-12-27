import { createServerFn } from "@tanstack/react-start";
import { guarded } from "../guard";
import { fields, text } from "../input";
import { team } from "../request";
import { acceptInvite, createWorkspace, switchWorkspace } from "../team";

export const createWorkspaceFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ name: text(fields(input).name, "Workspace name", 80) }))
  .handler(
    guarded("workspace.create", ({ data, headers }) => createWorkspace(team, headers, data.name)),
  );

export const switchWorkspaceFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({
    workspaceId: text(fields(input).workspaceId, "Workspace"),
  }))
  .handler(
    guarded("workspace.switch", ({ data, headers, user }) =>
      switchWorkspace(team, headers, user, data.workspaceId),
    ),
  );

export const acceptInviteFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ token: text(fields(input).token, "Invite link") }))
  .handler(
    guarded("invitation.accept", ({ data, headers, user }) =>
      acceptInvite(team, headers, user, data.token, new Date()),
    ),
  );
