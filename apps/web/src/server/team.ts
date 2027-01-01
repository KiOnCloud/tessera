import type { TextValues } from "~/i18n/text";
import type { Auth } from "./auth";
import { type Actor, type Role, type SignedInUser, takesLanguages } from "./authz";
import { createInviteToken, hashInviteToken } from "./invite-token";
import { inviteLetter } from "./letters";
import type { Db, Mailer } from "./platform";
import { Refusal } from "./refusal";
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
import { findPerson, findPersonByEmail } from "./repo/people";
import { requireSeat } from "./repo/plan";
import { listProjects } from "./repo/projects";
import { PLAN_LIMIT } from "./repo/word-count";
import { type Shown, ShownError } from "./shown-error";

export type TeamDeps = {
  db: Db;
  auth: Auth;
  mailer: Mailer | null;
  afterResponse(task: Promise<unknown>): void;
  inviteUrl(token: string): string;
};

export class TeamError extends ShownError {
  readonly status: 400 | 403 | 404 | 409;

  constructor(status: 400 | 403 | 404 | 409, shown: Shown, values?: TextValues) {
    super(shown, values);
    this.name = "TeamError";
    this.status = status;
  }
}

export type InviteState = "pending" | "accepted" | "expired" | "canceled";
export type InviteSummary = {
  workspaceId: string;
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
    throw new TeamError(400, "refusal.workspaceName");
  }
  const created = await deps.auth.api.createOrganization({
    body: { name: trimmed, slug: slugFor(trimmed) },
    headers,
  });
  if (!created) {
    throw new TeamError(400, "refusal.workspaceNotCreated");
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
    throw new TeamError(403, "refusal.notMember");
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
    throw new TeamError(404, "refusal.chosenProjectGone");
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
    throw new TeamError(400, "refusal.emailNotValid");
  }
  const projects = await checkProjects(
    deps.db,
    actor.membership.workspaceId,
    input.role,
    input.projects,
  );
  await requireSeat(deps.db, actor.membership.workspaceId, email, new Date());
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
  const [invited, inviter] = await Promise.all([
    findPersonByEmail(deps.db, email),
    findPerson(deps.db, actor.user.id),
  ]);
  deps.afterResponse(
    deps.mailer.send(
      inviteLetter(invited?.locale ?? inviter?.locale ?? "en", {
        to: email,
        inviter: actor.user.name,
        workspace: input.workspaceName,
        role: input.role,
        url: link,
      }),
    ),
  );
  return { link, emailed: true };
}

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
    throw new TeamError(404, "refusal.invitationNotPending");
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
    throw new TeamError(404, "refusal.invitationGone");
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
    workspaceId: invite.workspaceId,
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
    throw new TeamError(404, "refusal.inviteLinkNotValid");
  }
  if (invite.email.toLowerCase() !== user.email.toLowerCase()) {
    throw new TeamError(403, "refusal.inviteForOther", { email: invite.email });
  }
  const state = stateOf(invite, now);
  if (state === "expired" || state === "canceled") {
    throw new TeamError(409, "refusal.inviteClosed");
  }
  if (state === "pending") {
    const outcome = await acceptInvitation(deps.db, invite, user.id, now);
    if (outcome === "no-seat") throw new Refusal(PLAN_LIMIT, "plan.refusal.noSeat");
  }
  const membership = await findMembership(deps.db, user.id, invite.workspaceId);
  if (membership === null) {
    throw new TeamError(409, "refusal.inviteUsed");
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
    throw new TeamError(404, "refusal.memberGone");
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
    throw new TeamError(404, "refusal.memberGone");
  }
  await deps.auth.api.removeMember({
    body: { memberIdOrEmail: memberId, organizationId: actor.membership.workspaceId },
    headers,
  });
}
