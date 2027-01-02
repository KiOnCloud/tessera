import { createTestDb } from "tessera:test-db";
import type { Doer } from "../src/server/api-keys";
import { EVERYTHING } from "../src/server/authz";
import { member, memberLanguage, projectAccess, user, workspace } from "../src/server/db/schema";
import { OutboundFailure, type SendOutbound } from "../src/server/outbound";
import type { Db } from "../src/server/platform";
import type { AiSettings } from "../src/server/platform/settings";
import { createProject, findProjectById, type Project } from "../src/server/repo/projects";

export const now = new Date("2026-03-01T09:00:00.000Z");
export const later = new Date("2026-03-02T09:00:00.000Z");

export const programAt = (at: Date): Doer => ({ actorId: null, access: EVERYTHING, now: at });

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

export const withoutAi: AiSettings = {
  apiKey: undefined,
  baseUrl: undefined,
  model: "claude-sonnet-5-6",
  monthlyTileLimit: null,
  secondReaders: [],
};

export const nothingLeaves: SendOutbound = () => Promise.reject(new OutboundFailure("unreachable"));

type Membership = {
  role: "owner" | "developer" | "translator";
  languages?: readonly string[];
  permission?: "review" | "translate" | "view" | "edit" | "manage";
};

export async function addMember(
  db: Db,
  target: Project,
  name: string,
  { role, languages = [], permission }: Membership,
): Promise<string> {
  const userId = await addUser(db, name);
  const memberId = crypto.randomUUID();
  await db.insert(member).values({
    id: memberId,
    organizationId: target.workspaceId,
    userId,
    role,
    onlyChosenProjects: permission !== undefined,
    createdAt: now,
  });
  if (languages.length > 0) {
    await db.insert(memberLanguage).values(languages.map((lang) => ({ memberId, lang })));
  }
  if (permission !== undefined) {
    await db.insert(projectAccess).values({ memberId, projectId: target.id, permission });
  }
  return userId;
}
