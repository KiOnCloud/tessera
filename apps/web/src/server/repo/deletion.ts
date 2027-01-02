import { and, eq, exists, isNotNull, isNull, lt, not, type SQL, sql } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { runBatch } from "../db/batch";
import {
  apiKey,
  invitation,
  job,
  loginCode,
  member,
  memoryEntry,
  operation,
  project,
  stringKey,
  user,
  verification,
  webhook,
  workspace,
} from "../db/schema";
import type { Db } from "../platform";
import type { FileStorage } from "../platform/storage";
import { Refusal } from "../refusal";
import { jobInsert } from "./jobs";
import { paidPlanOf, plansHeldBy } from "./plan";
import type { Project } from "./projects";
import { inJson } from "./string-filter";
import { uncountProjects } from "./word-count";

export const TRASH_DAYS = 30;
const DAY_MS = 24 * 60 * 60_000;
const OPERATIONS_KEPT_MS = 2 * DAY_MS;
const KEYS_AT_ONCE = 200;
const ROWS_AT_ONCE = 1000;
const PARTS_AT_ONCE = 5;

type Outcome = "done" | "again";

export const projectFolder = (projectId: string) => `projects/${projectId}`;

const sameName = (typed: string, name: string) => typed.trim() === name.trim();

async function deletePart(
  db: Db,
  table: SQLiteTable,
  where: SQL | undefined,
  limit: number,
): Promise<number> {
  const removed = await db
    .delete(table)
    .where(sql`rowid in (select rowid from ${table} where ${where} limit ${limit})`)
    .returning({ gone: sql<number>`1` });
  return removed.length;
}

async function deleteInParts(
  db: Db,
  table: SQLiteTable,
  where: SQL | undefined,
  limit: number,
): Promise<Outcome> {
  for (let part = 0; part < PARTS_AT_ONCE; part++) {
    if ((await deletePart(db, table, where, limit)) < limit) return "done";
  }
  return "again";
}

const hideProjects = (db: Db, which: SQL | undefined, now: Date) => [
  db
    .delete(apiKey)
    .where(sql`${apiKey.projectId} in (select ${project.id} from ${project} where ${which})`),
  db
    .delete(webhook)
    .where(sql`${webhook.projectId} in (select ${project.id} from ${project} where ${which})`),
  db
    .update(project)
    .set({ deletedAt: now, sharesMemory: false, slug: sql`'deleted-' || ${project.id}` })
    .where(and(which, isNull(project.deletedAt))),
];

export async function deleteProject(
  db: Db,
  target: Project,
  typedName: string,
  now: Date,
): Promise<void> {
  if (!sameName(typedName, target.name)) {
    throw new Refusal(400, "refusal.typeProjectName", { name: target.name });
  }
  await runBatch(db, [
    ...hideProjects(db, eq(project.id, target.id), now),
    ...uncountProjects(db, target.workspaceId, sql`${target.id}`),
    jobInsert(db, {
      id: `project.delete:${target.id}`,
      kind: "project.delete",
      payload: { projectId: target.id },
      runAt: now,
    }),
  ]);
}

export async function deleteProjectPart(
  db: Db,
  storage: FileStorage,
  projectId: string,
): Promise<Outcome> {
  const [found] = await db
    .select({ id: project.id })
    .from(project)
    .where(and(eq(project.id, projectId), isNotNull(project.deletedAt)));
  if (found === undefined) return "done";
  const keys = await deleteInParts(db, stringKey, eq(stringKey.projectId, projectId), KEYS_AT_ONCE);
  if (keys === "again") return "again";
  const memory = eq(memoryEntry.projectId, projectId);
  if ((await deleteInParts(db, memoryEntry, memory, ROWS_AT_ONCE)) === "again") return "again";
  const operations = eq(operation.projectId, projectId);
  if ((await deleteInParts(db, operation, operations, ROWS_AT_ONCE)) === "again") return "again";
  await storage.removeUnder(projectFolder(projectId));
  await db.delete(project).where(eq(project.id, projectId));
  return "done";
}

export async function deleteWorkspace(
  db: Db,
  workspaceId: string,
  typedName: string,
  now: Date,
): Promise<void> {
  const [found] = await db
    .select({ name: workspace.name })
    .from(workspace)
    .where(eq(workspace.id, workspaceId));
  if (found === undefined) throw new Refusal(404, "refusal.workspaceGone");
  if (!sameName(typedName, found.name)) {
    throw new Refusal(400, "refusal.typeWorkspaceName", { name: found.name });
  }
  if (await paidPlanOf(db, workspaceId)) {
    throw new Refusal(409, "refusal.planStillPaid", { workspaces: found.name });
  }
  await runBatch(db, [
    ...hideProjects(db, eq(project.workspaceId, workspaceId), now),
    db.delete(invitation).where(eq(invitation.organizationId, workspaceId)),
    db.delete(member).where(eq(member.organizationId, workspaceId)),
    jobInsert(db, {
      id: `workspace.delete:${workspaceId}`,
      kind: "workspace.delete",
      payload: { workspaceId },
      runAt: now,
    }),
  ]);
}

export async function deleteWorkspacePart(
  db: Db,
  storage: FileStorage,
  workspaceId: string,
  now: Date,
): Promise<Outcome> {
  const [stillUsed] = await db
    .select({ id: member.id })
    .from(member)
    .where(eq(member.organizationId, workspaceId))
    .limit(1);
  if (stillUsed !== undefined) return "done";
  await runBatch(db, hideProjects(db, eq(project.workspaceId, workspaceId), now));
  const [next] = await db
    .select({ id: project.id })
    .from(project)
    .where(eq(project.workspaceId, workspaceId))
    .limit(1);
  if (next !== undefined) {
    await deleteProjectPart(db, storage, next.id);
    return "again";
  }
  await db.delete(workspace).where(eq(workspace.id, workspaceId));
  return "done";
}

const colleague = sql`colleague`;

const withOthers = (also: SQL = sql`true`) =>
  sql`exists (select 1 from ${member} ${colleague}
    where ${colleague}.workspace_id = ${member.organizationId}
      and ${colleague}.user_id <> ${member.userId} and ${also})`;

const leavesNoOwner = (userId: string) =>
  and(
    eq(member.userId, userId),
    eq(member.role, "owner"),
    withOthers(),
    not(withOthers(sql`${colleague}.role = 'owner'`)),
  );

export type AccountEnd = { alone: string[]; needOwner: string[] };

export async function readAccountEnd(db: Db, userId: string): Promise<AccountEnd> {
  const named = (where: SQL | undefined) =>
    db
      .select({ name: workspace.name })
      .from(member)
      .innerJoin(workspace, eq(workspace.id, member.organizationId))
      .where(where)
      .orderBy(workspace.name);
  const alone = await named(and(eq(member.userId, userId), not(withOthers())));
  const needOwner = await named(leavesNoOwner(userId));
  return { alone: alone.map(({ name }) => name), needOwner: needOwner.map(({ name }) => name) };
}

export async function deleteAccount(db: Db, userId: string, now: Date): Promise<void> {
  const [found] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId));
  if (found === undefined) return;
  const paid = await plansHeldBy(db, userId);
  if (paid.length > 0) {
    throw new Refusal(409, "refusal.planStillPaid", { workspaces: paid.join(", ") });
  }
  const gone = not(exists(db.select({ one: sql`1` }).from(user).where(eq(user.id, userId))));
  await db.batch([
    db.update(loginCode).set({ usedAt: now, name: null }).where(eq(loginCode.email, found.email)),
    db
      .insert(job)
      .select(
        sql`select 'workspace.delete:' || ${member.organizationId}, 'workspace.delete',
          json_object('workspaceId', ${member.organizationId}), ${now.getTime()}, 0, null, null,
          ${now.getTime()}
        from ${member} where ${and(eq(member.userId, userId), not(withOthers()))}`,
      )
      .onConflictDoNothing(),
    db
      .delete(user)
      .where(
        and(
          eq(user.id, userId),
          not(exists(db.select({ one: sql`1` }).from(member).where(leavesNoOwner(userId)))),
        ),
      ),
    db
      .delete(invitation)
      .where(and(sql`lower(${invitation.email}) = ${found.email.toLowerCase()}`, gone)),
    db.delete(verification).where(and(eq(verification.value, userId), gone)),
  ]);
  const [kept] = await db.select({ id: user.id }).from(user).where(eq(user.id, userId));
  if (kept === undefined) return;
  const { needOwner } = await readAccountEnd(db, userId);
  throw new Refusal(409, "refusal.onlyOwner", { workspaces: needOwner.join(", ") });
}

export async function purgeKeys(
  db: Db,
  target: Project,
  keyIds: readonly string[],
): Promise<number> {
  const gone = await db
    .delete(stringKey)
    .where(
      and(
        eq(stringKey.projectId, target.id),
        isNotNull(stringKey.deletedAt),
        inJson(stringKey.id, keyIds),
      ),
    )
    .returning({ id: stringKey.id });
  return gone.length;
}

export const purgeOldTrash = (db: Db, now: Date): Promise<Outcome> =>
  deleteInParts(
    db,
    stringKey,
    lt(stringKey.deletedAt, new Date(now.getTime() - TRASH_DAYS * DAY_MS)),
    KEYS_AT_ONCE,
  );

export const forgetOldOperations = (db: Db, now: Date): Promise<Outcome> =>
  deleteInParts(
    db,
    operation,
    lt(operation.createdAt, new Date(now.getTime() - OPERATIONS_KEPT_MS)),
    ROWS_AT_ONCE / 10,
  );
