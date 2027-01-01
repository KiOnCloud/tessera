import type { Auth } from "./auth";
import { type Actor, type Role, type SignedInUser, takesLanguages } from "./authz";
import { createInviteToken, hashInviteToken } from "./invite-token";
import type { Db, Mailer } from "./platform";
import {
  acceptInvitation,
  type ChosenProjects,
  findInvitationInWorkspace,
  findInvite,
  findMemberInWorkspace,
  findMembership,
  replaceMemberAccess,
  saveInviteLink,
} from "./repo/members";
import { listProjects } from "./repo/projects";

export type TeamDeps = {
  db: Db;
  auth: Auth;
  mailer: Mailer | null;
  afterResponse(task: Promise<unknown>): void;
  inviteUrl(token: string): string;
};

export class TeamError extends Error {
  readonly status: 400 | 403 | 404 | 409;

  constructor(status: 400 | 403 | 404 | 409, message: string) {
    super(message);
    this.name = "TeamError";
    this.status = status;
  }
}

export type InviteState = "pending" | "accepted" | "expired" | "canceled";
export type InviteSummary = {
  workspaceName: string;
  email: string;
  role: Role;
  languages: string[];
  state: InviteState;
};

const slugFor = (name: string) => {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const suffix = crypto.randomUUID().slice(0, 8);
  return base === "" ? suffix : `${base}-${suffix}`;
};

const stateOf = (invite: { status: string; expiresAt: Date }, now: Date): InviteState => {
  if (invite.status === "accepted") return "accepted";
  if (invite.status !== "pending") return "canceled";
  return invite.expiresAt.getTime() > now.getTime() ? "pending" : "expired";
};

export async function createWorkspace(
  deps: TeamDeps,
  headers: Headers,
  name: string,
): Promise<{ workspaceId: string }> {
  const trimmed = name.trim();
  if (trimmed === "") {
    throw new TeamError(400, "Give the workspace a name.");
  }
  const created = await deps.auth.api.createOrganization({
    body: { name: trimmed, slug: slugFor(trimmed) },
    headers,
  });
  if (!created) {
    throw new TeamError(400, "The workspace could not be created.");
  }
  return { workspaceId: created.id };
}

export async function switchWorkspace(
  deps: TeamDeps,
  headers: Headers,
  user: SignedInUser,
  workspaceId: string,
): Promise<void> {
  if ((await findMembership(deps.db, user.id, workspaceId)) === null) {
    throw new TeamError(403, "You are not a member of that workspace.");
  }
  await deps.auth.api.setActiveOrganization({ body: { organizationId: workspaceId }, headers });
}

async function issueLink(
  deps: TeamDeps,
  invitationId: string,
  access: { languages: string[]; projects: ChosenProjects },
): Promise<string> {
  const token = createInviteToken();
  await saveInviteLink(deps.db, {
    invitationId,
    tokenHash: await hashInviteToken(token),
    ...access,
  });
  return deps.inviteUrl(token);
}

async function checkProjects(
  db: Db,
  workspaceId: string,
  role: Role,
  chosen: ChosenProjects,
): Promise<ChosenProjects> {
  if (chosen === null || role === "owner") return null;
  const known = new Set((await listProjects(db, workspaceId)).map((project) => project.id));
  if (Object.keys(chosen).some((id) => !known.has(id))) {
    throw new TeamError(404, "One of these projects no longer exists. Open this dialog again.");
  }
  return Object.fromEntries(
    Object.entries(chosen).map(([id, access]) => [
      id,
      takesLanguages(access.permission) ? access : { ...access, languages: null },
    ]),
  );
}

export async function inviteMember(
  deps: TeamDeps,
  headers: Headers,
  actor: Actor,
  input: {
    email: string;
    role: Role;
    languages: string[];
    projects: ChosenProjects;
    workspaceName: string;
  },
): Promise<{ link: string; emailed: boolean }> {
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new TeamError(400, "Enter a valid email address.");
  }
  const projects = await checkProjects(
    deps.db,
    actor.membership.workspaceId,
    input.role,
    input.projects,
  );
  const created = await deps.auth.api.createInvitation({
    body: {
      email,
      role: input.role,
      organizationId: actor.membership.workspaceId,
      resend: true,
    },
    headers,
  });
  const link = await issueLink(deps, created.id, { languages: input.languages, projects });
  if (deps.mailer === null) {
    return { link, emailed: false };
  }
  deps.afterResponse(
    deps.mailer.send({
      to: email,
      subject: `${actor.user.name} invited you to ${input.workspaceName} on Tessera`,
      text: `${actor.user.name} invited you to join ${input.workspaceName} as ${input.role}.\n\nOpen this link to accept. It expires in 7 days.\n\n${link}`,
      html: `<p>${escapeHtml(actor.user.name)} invited you to join ${escapeHtml(input.workspaceName)} as ${input.role}.</p><p><a href="${link}">Accept the invitation</a></p><p>The link expires in 7 days.</p>`,
    }),
  );
  return { link, emailed: true };
}

const escapeHtml = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export async function renewInviteLink(
  deps: TeamDeps,
  actor: Actor,
  invitationId: string,
): Promise<{ link: string }> {
  const found = await findInvitationInWorkspace(
    deps.db,
    actor.membership.workspaceId,
    invitationId,
  );
  if (found === null || found.status !== "pending") {
    throw new TeamError(404, "That invitation is no longer pending.");
  }
  const { languages, projects } = found;
  return { link: await issueLink(deps, invitationId, { languages, projects }) };
}

export async function cancelInvitation(
  deps: TeamDeps,
  headers: Headers,
  actor: Actor,
  invitationId: string,
): Promise<void> {
  const found = await findInvitationInWorkspace(
    deps.db,
    actor.membership.workspaceId,
    invitationId,
  );
  if (found === null) {
    throw new TeamError(404, "That invitation does not exist in this workspace.");
  }
  if (found.status !== "pending") return;
  await deps.auth.api.cancelInvitation({ body: { invitationId }, headers });
}

export async function describeInvite(
  deps: Pick<TeamDeps, "db">,
  token: string,
  now: Date,
): Promise<InviteSummary | null> {
  const invite = await findInvite(deps.db, await hashInviteToken(token));
  if (invite === null) return null;
  return {
    workspaceName: invite.workspaceName,
    email: invite.email,
    role: invite.role,
    languages: invite.languages,
    state: stateOf(invite, now),
  };
}

export async function acceptInvite(
  deps: TeamDeps,
  headers: Headers,
  user: SignedInUser,
  token: string,
  now: Date,
): Promise<{ workspaceId: string }> {
  const invite = await findInvite(deps.db, await hashInviteToken(token));
  if (invite === null) {
    throw new TeamError(
      404,
      "This invite link is not valid. Ask the workspace owner for a new one.",
    );
  }
  if (invite.email.toLowerCase() !== user.email.toLowerCase()) {
    throw new TeamError(
      403,
      `This invitation is for ${invite.email}. Sign in with that email to accept it.`,
    );
  }
  const state = stateOf(invite, now);
  if (state === "expired" || state === "canceled") {
    throw new TeamError(
      409,
      "This invitation is no longer open. Ask the workspace owner for a new one.",
    );
  }
  if (state === "pending") {
    await acceptInvitation(deps.db, invite, user.id, now);
  }
  const membership = await findMembership(deps.db, user.id, invite.workspaceId);
  if (membership === null) {
    throw new TeamError(
      409,
      "This invitation was already used. Ask the workspace owner for a new one.",
    );
  }
  await deps.auth.api.setActiveOrganization({
    body: { organizationId: invite.workspaceId },
    headers,
  });
  return { workspaceId: invite.workspaceId };
}

export async function updateMember(
  deps: TeamDeps,
  headers: Headers,
  actor: Actor,
  input: { memberId: string; role: Role; languages: string[]; projects: ChosenProjects },
): Promise<void> {
  const target = await findMemberInWorkspace(deps.db, actor.membership.workspaceId, input.memberId);
  if (target === null) {
    throw new TeamError(404, "That member does not exist in this workspace.");
  }
  const projects = await checkProjects(
    deps.db,
    actor.membership.workspaceId,
    input.role,
    input.projects,
  );
  if (target.role !== input.role) {
    await deps.auth.api.updateMemberRole({
      body: {
        memberId: input.memberId,
        role: input.role,
        organizationId: actor.membership.workspaceId,
      },
      headers,
    });
  }
  const access = { languages: input.languages, projects };
  await replaceMemberAccess(deps.db, input.memberId, access);
}

export async function removeMember(
  deps: TeamDeps,
  headers: Headers,
  actor: Actor,
  memberId: string,
): Promise<void> {
  const target = await findMemberInWorkspace(deps.db, actor.membership.workspaceId, memberId);
  if (target === null) {
    throw new TeamError(404, "That member does not exist in this workspace.");
  }
  await deps.auth.api.removeMember({
    body: { memberIdOrEmail: memberId, organizationId: actor.membership.workspaceId },
    headers,
  });
}
