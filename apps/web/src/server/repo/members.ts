import { and, count, eq, gt, inArray, sql } from "drizzle-orm";
import { type Access, isRole, type Membership, type Role } from "../authz";
import { runBatch, type Statement } from "../db/batch";
import { chunkRows } from "../db/chunk";
import {
  invitation,
  inviteLink,
  member,
  memberLanguage,
  projectAccess,
  user,
  workspace,
} from "../db/schema";
import type { Db } from "../platform";
import { takeSeat } from "./plan";
import { inJson } from "./string-filter";
import { isOverPlan } from "./word-count";

export type ChosenProjects = Record<string, Access> | null;

export type Invite = {
  invitationId: string;
  workspaceId: string;
  workspaceName: string;
  email: string;
  role: Role;
  status: string;
  expiresAt: Date;
  languages: string[];
  projects: ChosenProjects;
};

export type TeamMember = {
  memberId: string;
  userId: string;
  name: string;
  email: string;
  role: Role;
  languages: string[];
  projects: ChosenProjects;
};

export type PendingInvitation = {
  invitationId: string;
  email: string;
  role: Role;
  languages: string[];
  projects: ChosenProjects;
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
      projects: inviteLink.projects,
    })
    .from(inviteLink)
    .innerJoin(invitation, eq(invitation.id, inviteLink.invitationId))
    .innerJoin(workspace, eq(workspace.id, invitation.organizationId))
    .where(eq(inviteLink.tokenHash, tokenHash));
  return row ? { ...row, role: roleOf(row.role) } : null;
}

export async function saveInviteLink(
  db: Db,
  link: {
    invitationId: string;
    tokenHash: string;
    languages: string[];
    projects: ChosenProjects;
  },
): Promise<void> {
  await db
    .insert(inviteLink)
    .values(link)
    .onConflictDoUpdate({
      target: inviteLink.invitationId,
      set: {
        tokenHash: link.tokenHash,
        languages: link.languages,
        projects: link.projects,
      },
    });
}

export async function findInvitationInWorkspace(
  db: Db,
  workspaceId: string,
  invitationId: string,
): Promise<{
  email: string;
  status: string;
  languages: string[];
  projects: ChosenProjects;
} | null> {
  const [row] = await db
    .select({
      email: invitation.email,
      status: invitation.status,
      languages: inviteLink.languages,
      projects: inviteLink.projects,
    })
    .from(invitation)
    .leftJoin(inviteLink, eq(inviteLink.invitationId, invitation.id))
    .where(and(eq(invitation.id, invitationId), eq(invitation.organizationId, workspaceId)));
  return row ? { ...row, languages: row.languages ?? [], projects: row.projects } : null;
}

const asRow = (memberId: string, projectId: string, access: Access) => ({
  memberId,
  projectId,
  permission: access.permission,
  languages: access.languages === null ? null : [...access.languages],
});

export async function acceptInvitation(
  db: Db,
  invite: Invite,
  userId: string,
  now: Date,
): Promise<"joined" | "no-seat"> {
  const memberId = crypto.randomUUID();
  const joined = sql`exists (select 1 from member where id = ${memberId})`;
  const open = sql`exists (select 1 from invitation
    where id = ${invite.invitationId} and status = 'pending' and expires_at > ${now.getTime()})`;
  const statements: Statement[] = [
    db.insert(member).select(
      sql`select ${memberId}, ${invite.workspaceId}, ${userId}, ${invite.role}, ${now.getTime()},
        ${invite.projects === null ? 0 : 1}
        where ${open} and not exists (
          select 1 from member where workspace_id = ${invite.workspaceId} and user_id = ${userId})`,
    ),
    db.insert(memberLanguage).select(
      sql`select distinct ${memberId}, value from json_each(${JSON.stringify(invite.languages)})
          where ${joined}`,
    ),
    db.insert(projectAccess).select(
      sql`select ${memberId}, chosen.key, json_extract(chosen.value, '$.permission'),
          json_extract(chosen.value, '$.languages')
        from json_each(${JSON.stringify(invite.projects ?? {})}) chosen
        join project on project.id = chosen.key and project.workspace_id = ${invite.workspaceId}
        where ${joined}`,
    ),
    db
      .update(invitation)
      .set({ status: "accepted" })
      .where(and(eq(invitation.id, invite.invitationId), eq(invitation.status, "pending"), joined)),
    ...takeSeat(db, invite.workspaceId, memberId, now),
  ];
  try {
    await runBatch(db, statements);
    return "joined";
  } catch (error) {
    if (!isOverPlan(error)) throw error;
    return "no-seat";
  }
}

export async function replaceMemberAccess(
  db: Db,
  memberId: string,
  access: { languages: readonly string[]; projects: ChosenProjects },
): Promise<void> {
  const rows = Object.entries(access.projects ?? {}).map(([projectId, entry]) =>
    asRow(memberId, projectId, entry),
  );
  const statements: Statement[] = [
    db.delete(memberLanguage).where(eq(memberLanguage.memberId, memberId)),
    db.delete(projectAccess).where(eq(projectAccess.memberId, memberId)),
    db
      .update(member)
      .set({ onlyChosenProjects: access.projects !== null })
      .where(eq(member.id, memberId)),
  ];
  for (const part of chunkRows(
    access.languages.map((lang) => ({ memberId, lang })),
    2,
  )) {
    statements.push(db.insert(memberLanguage).values(part));
  }
  for (const part of chunkRows(rows, 4)) {
    statements.push(db.insert(projectAccess).values(part));
  }
  await runBatch(db, statements);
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

async function accessByMember(
  db: Db,
  memberIds: readonly string[],
): Promise<Map<string, Record<string, Access>>> {
  const byMember = new Map<string, Record<string, Access>>();
  const rows = await db
    .select()
    .from(projectAccess)
    .where(inJson(projectAccess.memberId, memberIds));
  for (const { memberId, projectId, permission, languages } of rows) {
    byMember.set(memberId, {
      ...byMember.get(memberId),
      [projectId]: { permission, languages },
    });
  }
  return byMember;
}

export async function findMembership(
  db: Db,
  userId: string,
  workspaceId: string,
): Promise<Membership | null> {
  const [row] = await db
    .select({
      memberId: member.id,
      role: member.role,
      onlyChosenProjects: member.onlyChosenProjects,
    })
    .from(member)
    .where(and(eq(member.userId, userId), eq(member.organizationId, workspaceId)));
  if (!row) return null;
  const [languages, chosen] = await Promise.all([
    languagesByMember(db, [row.memberId]),
    row.onlyChosenProjects ? accessByMember(db, [row.memberId]) : null,
  ]);
  return {
    workspaceId,
    memberId: row.memberId,
    role: roleOf(row.role),
    languages: languages.get(row.memberId) ?? [],
    chosenProjects: chosen && (chosen.get(row.memberId) ?? {}),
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
      onlyChosenProjects: member.onlyChosenProjects,
    })
    .from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(eq(member.organizationId, workspaceId))
    .orderBy(member.createdAt, member.id);
  const memberIds = rows.map((row) => row.memberId);
  const [languages, chosen] = await Promise.all([
    languagesByMember(db, memberIds),
    accessByMember(db, memberIds),
  ]);
  return rows.map(({ onlyChosenProjects, ...row }) => ({
    ...row,
    role: roleOf(row.role),
    languages: languages.get(row.memberId) ?? [],
    projects: onlyChosenProjects ? (chosen.get(row.memberId) ?? {}) : null,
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
      projects: inviteLink.projects,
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
