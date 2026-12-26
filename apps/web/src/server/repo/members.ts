import { and, count, eq, gt, inArray } from "drizzle-orm";
import { isRole, type Membership, type Role } from "../authz";
import { invitation, inviteLink, member, memberLanguage, user, workspace } from "../db/schema";
import type { Db } from "../platform";

export type Invite = {
  invitationId: string;
  workspaceId: string;
  workspaceName: string;
  email: string;
  role: Role;
  status: string;
  expiresAt: Date;
  languages: string[];
};

export type TeamMember = {
  memberId: string;
  userId: string;
  name: string;
  email: string;
  role: Role;
  languages: string[];
};

export type PendingInvitation = {
  invitationId: string;
  email: string;
  role: Role;
  languages: string[];
  expiresAt: Date;
};

export type WorkspaceSummary = { id: string; name: string; role: Role };

const roleOf = (value: string | null): Role => {
  if (!isRole(value)) {
    throw new Error(`stored role "${value}" is not one of the known roles`);
  }
  return value;
};

export async function countUsers(db: Db): Promise<number> {
  const [row] = await db.select({ total: count() }).from(user);
  return row?.total ?? 0;
}

export async function findInvite(db: Db, tokenHash: string): Promise<Invite | null> {
  const [row] = await db
    .select({
      invitationId: invitation.id,
      workspaceId: invitation.organizationId,
      workspaceName: workspace.name,
      email: invitation.email,
      role: invitation.role,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
      languages: inviteLink.languages,
    })
    .from(inviteLink)
    .innerJoin(invitation, eq(invitation.id, inviteLink.invitationId))
    .innerJoin(workspace, eq(workspace.id, invitation.organizationId))
    .where(eq(inviteLink.tokenHash, tokenHash));
  return row ? { ...row, role: roleOf(row.role) } : null;
}

export async function saveInviteLink(
  db: Db,
  link: { invitationId: string; tokenHash: string; languages: string[] },
): Promise<void> {
  await db
    .insert(inviteLink)
    .values(link)
    .onConflictDoUpdate({
      target: inviteLink.invitationId,
      set: { tokenHash: link.tokenHash, languages: link.languages },
    });
}

export async function findInvitationInWorkspace(
  db: Db,
  workspaceId: string,
  invitationId: string,
): Promise<{ email: string; status: string; languages: string[] } | null> {
  const [row] = await db
    .select({
      email: invitation.email,
      status: invitation.status,
      languages: inviteLink.languages,
    })
    .from(invitation)
    .leftJoin(inviteLink, eq(inviteLink.invitationId, invitation.id))
    .where(and(eq(invitation.id, invitationId), eq(invitation.organizationId, workspaceId)));
  return row ? { ...row, languages: row.languages ?? [] } : null;
}

export async function addMemberLanguages(
  db: Db,
  memberId: string,
  languages: readonly string[],
): Promise<void> {
  if (languages.length === 0) return;
  await db
    .insert(memberLanguage)
    .values(languages.map((lang) => ({ memberId, lang })))
    .onConflictDoNothing();
}

export async function replaceMemberLanguages(
  db: Db,
  memberId: string,
  languages: readonly string[],
): Promise<void> {
  const clear = db.delete(memberLanguage).where(eq(memberLanguage.memberId, memberId));
  if (languages.length === 0) {
    await clear;
    return;
  }
  await db.batch([
    clear,
    db.insert(memberLanguage).values(languages.map((lang) => ({ memberId, lang }))),
  ]);
}

async function languagesByMember(db: Db, memberIds: string[]): Promise<Map<string, string[]>> {
  const byMember = new Map<string, string[]>();
  if (memberIds.length === 0) return byMember;
  const rows = await db
    .select()
    .from(memberLanguage)
    .where(inArray(memberLanguage.memberId, memberIds))
    .orderBy(memberLanguage.lang);
  for (const row of rows) {
    byMember.set(row.memberId, [...(byMember.get(row.memberId) ?? []), row.lang]);
  }
  return byMember;
}

export async function findMembership(
  db: Db,
  userId: string,
  workspaceId: string,
): Promise<Membership | null> {
  const [row] = await db
    .select({ memberId: member.id, role: member.role })
    .from(member)
    .where(and(eq(member.userId, userId), eq(member.organizationId, workspaceId)));
  if (!row) return null;
  const languages = await languagesByMember(db, [row.memberId]);
  return {
    workspaceId,
    memberId: row.memberId,
    role: roleOf(row.role),
    languages: languages.get(row.memberId) ?? [],
  };
}

export async function findMemberInWorkspace(
  db: Db,
  workspaceId: string,
  memberId: string,
): Promise<{ memberId: string; userId: string; role: Role } | null> {
  const [row] = await db
    .select({ memberId: member.id, userId: member.userId, role: member.role })
    .from(member)
    .where(and(eq(member.id, memberId), eq(member.organizationId, workspaceId)));
  return row ? { ...row, role: roleOf(row.role) } : null;
}

export async function listMembers(db: Db, workspaceId: string): Promise<TeamMember[]> {
  const rows = await db
    .select({
      memberId: member.id,
      userId: user.id,
      name: user.name,
      email: user.email,
      role: member.role,
    })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(eq(member.organizationId, workspaceId))
    .orderBy(member.createdAt, member.id);
  const languages = await languagesByMember(
    db,
    rows.map((row) => row.memberId),
  );
  return rows.map((row) => ({
    ...row,
    role: roleOf(row.role),
    languages: languages.get(row.memberId) ?? [],
  }));
}

export async function listPendingInvitations(
  db: Db,
  workspaceId: string,
  now: Date,
): Promise<PendingInvitation[]> {
  const rows = await db
    .select({
      invitationId: invitation.id,
      email: invitation.email,
      role: invitation.role,
      languages: inviteLink.languages,
      expiresAt: invitation.expiresAt,
    })
    .from(invitation)
    .leftJoin(inviteLink, eq(inviteLink.invitationId, invitation.id))
    .where(
      and(
        eq(invitation.organizationId, workspaceId),
        eq(invitation.status, "pending"),
        gt(invitation.expiresAt, now),
      ),
    )
    .orderBy(invitation.createdAt, invitation.id);
  return rows.map((row) => ({
    ...row,
    role: roleOf(row.role),
    languages: row.languages ?? [],
  }));
}

export async function listWorkspacesOf(db: Db, userId: string): Promise<WorkspaceSummary[]> {
  const rows = await db
    .select({ id: workspace.id, name: workspace.name, role: member.role })
    .from(member)
    .innerJoin(workspace, eq(workspace.id, member.organizationId))
    .where(eq(member.userId, userId))
    .orderBy(workspace.name, workspace.id);
  return rows.map((row) => ({ ...row, role: roleOf(row.role) }));
}
