import { createTestDb } from "tessera:test-db";
import { user, workspace } from "../src/server/db/schema";
import { OutboundFailure, type SendOutbound } from "../src/server/outbound";
import type { Db } from "../src/server/platform";
import { createProject, findProjectById, type Project } from "../src/server/repo/projects";

export const now = new Date("2026-03-01T09:00:00.000Z");
export const later = new Date("2026-03-02T09:00:00.000Z");

export async function addWorkspace(db: Db, name: string): Promise<string> {
  const id = crypto.randomUUID();
  await db.insert(workspace).values({ id, name, slug: id, createdAt: now });
  return id;
}

export async function addUser(db: Db, name: string): Promise<string> {
  const id = crypto.randomUUID();
  await db
    .insert(user)
    .values({ id, name, email: `${id}@tessera.test`, createdAt: now, updatedAt: now });
  return id;
}

export async function createProjectFixture(languages: readonly string[] = ["vi", "ja"]): Promise<{
  db: Db;
  workspaceId: string;
  project: Project;
  actorId: string;
}> {
  const db = await createTestDb();
  const workspaceId = await addWorkspace(db, "Acme");
  const actorId = await addUser(db, "Linh");
  const project = await createProject(
    db,
    { workspaceId, name: "Demo", sourceLang: "en", fileFormat: "json-flat", languages },
    now,
  );
  return { db, workspaceId, project, actorId };
}

export async function reloadProject(db: Db, target: Project): Promise<Project> {
  const found = await findProjectById(db, target.id);
  if (found === null) throw new Error("the project is gone");
  return found;
}

export const nothingLeaves: SendOutbound = () => Promise.reject(new OutboundFailure("unreachable"));
