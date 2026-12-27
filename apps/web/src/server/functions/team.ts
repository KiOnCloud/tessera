import { createServerFn } from "@tanstack/react-start";
import { can, ROLES } from "../authz";
import { guarded } from "../guard";
import { fields, languageList, oneOf, text } from "../input";
import { platform } from "../platform";
import {
  listMembers,
  listPendingInvitations,
  listWorkspacesOf,
  type PendingInvitation,
  type TeamMember,
} from "../repo/members";
import { team } from "../request";
import {
  cancelInvitation,
  inviteMember,
  removeMember,
  renewInviteLink,
  updateMember,
} from "../team";

const invitableRoles = ["developer", "translator"] as const;

export type TeamPage = {
  members: TeamMember[];
  invitations: PendingInvitation[];
  canManage: boolean;
  currentMemberId: string;
  emailInvites: boolean;
};

export const getTeam = createServerFn({ method: "GET" }).handler(
  guarded("member.list", async ({ membership }): Promise<TeamPage> => {
    const canManage = can(membership.role, "member.invite");
    return {
      members: await listMembers(platform.db, membership.workspaceId),
      invitations: canManage
        ? await listPendingInvitations(platform.db, membership.workspaceId, new Date())
        : [],
      canManage,
      currentMemberId: membership.memberId,
      emailInvites: platform.mailer !== null,
    };
  }),
);

export const inviteMemberFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      email: text(body.email, "Email"),
      role: oneOf(body.role, invitableRoles, "Role"),
      languages: languageList(body.languages, "Languages"),
    };
  })
  .handler(
    guarded("member.invite", async ({ data, headers, user, membership }) => {
      const workspaces = await listWorkspacesOf(platform.db, user.id);
      const workspaceName =
        workspaces.find((entry) => entry.id === membership.workspaceId)?.name ?? "a workspace";
      return inviteMember(team, headers, { user, membership }, { ...data, workspaceName });
    }),
  );

export const renewInviteLinkFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({
    invitationId: text(fields(input).invitationId, "Invitation"),
  }))
  .handler(
    guarded("member.invite", ({ data, user, membership }) =>
      renewInviteLink(team, { user, membership }, data.invitationId),
    ),
  );

export const cancelInvitationFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({
    invitationId: text(fields(input).invitationId, "Invitation"),
  }))
  .handler(
    guarded("invitation.cancel", ({ data, headers, user, membership }) =>
      cancelInvitation(team, headers, { user, membership }, data.invitationId),
    ),
  );

export const updateMemberFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      memberId: text(body.memberId, "Member"),
      role: oneOf(body.role, ROLES, "Role"),
      languages: languageList(body.languages, "Languages"),
    };
  })
  .handler(
    guarded("member.update", ({ data, headers, user, membership }) =>
      updateMember(team, headers, { user, membership }, data),
    ),
  );

export const removeMemberFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ memberId: text(fields(input).memberId, "Member") }))
  .handler(
    guarded("member.remove", ({ data, headers, user, membership }) =>
      removeMember(team, headers, { user, membership }, data.memberId),
    ),
  );
