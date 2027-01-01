import { and, count, eq } from "drizzle-orm";
import { projectSite, user } from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import type { Project } from "./projects";

export const MAX_WEBSITES = 20;

export type Website = { origin: string; createdAt: number; createdBy: string | null };

const isSite = (target: Project, origin: string) =>
  and(eq(projectSite.projectId, target.id), eq(projectSite.origin, origin));

export async function listWebsites(db: Db, target: Project): Promise<Website[]> {
  const rows = await db
    .select({
      origin: projectSite.origin,
      createdAt: projectSite.createdAt,
      createdBy: user.name,
    })
    .from(projectSite)
    .leftJoin(user, eq(user.id, projectSite.createdBy))
    .where(eq(projectSite.projectId, target.id))
    .orderBy(projectSite.origin);
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.getTime() }));
}

export async function isListedWebsite(db: Db, target: Project, origin: string): Promise<boolean> {
  const rows = await db
    .select({ origin: projectSite.origin })
    .from(projectSite)
    .where(isSite(target, origin));
  return rows.length > 0;
}

export async function addWebsite(
  db: Db,
  target: Project,
  origin: string,
  { actorId, now }: { actorId: string; now: Date },
): Promise<void> {
  if (await isListedWebsite(db, target, origin)) return;
  const [held] = await db
    .select({ total: count() })
    .from(projectSite)
    .where(eq(projectSite.projectId, target.id));
  if ((held?.total ?? 0) >= MAX_WEBSITES) {
    throw new Refusal(409, "refusal.tooManyWebsites", { max: MAX_WEBSITES });
  }
  await db
    .insert(projectSite)
    .values({ projectId: target.id, origin, createdAt: now, createdBy: actorId })
    .onConflictDoNothing();
}

export async function removeWebsite(db: Db, target: Project, origin: string): Promise<void> {
  await db.delete(projectSite).where(isSite(target, origin));
}
