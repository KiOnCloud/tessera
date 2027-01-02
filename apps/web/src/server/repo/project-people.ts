import { and, eq, exists, isNull, not, or, type SQL, sql } from "drizzle-orm";
import { type Access, accessTo, type Role } from "../authz";
import { member, notificationMute, project, projectAccess } from "../db/schema";
import type { Db } from "../platform";
import { listMembers } from "./members";
import type { Project } from "./projects";

export type ProjectPerson = {
  id: string;
  name: string;
  email: string;
  role: Role;
  access: Access | null;
};

export async function listWorkspacePeople(db: Db, target: Project): Promise<ProjectPerson[]> {
  const members = await listMembers(db, target.workspaceId);
  return members.map(({ userId, name, email, role, languages, projects }) => ({
    id: userId,
    name,
    email,
    role,
    access: accessTo({ role, languages, chosenProjects: projects }, target.id),
  }));
}

export const mayOpen = (db: Db, userId: string): SQL =>
  exists(
    db
      .select({ one: sql`1` })
      .from(member)
      .where(
        and(
          eq(member.organizationId, project.workspaceId),
          eq(member.userId, userId),
          isNull(project.deletedAt),
          or(
            eq(member.role, "owner"),
            eq(member.onlyChosenProjects, false),
            exists(
              db
                .select({ one: sql`1` })
                .from(projectAccess)
                .where(
                  and(
                    eq(projectAccess.memberId, member.id),
                    eq(projectAccess.projectId, project.id),
                  ),
                ),
            ),
          ),
        ),
      ),
  );

export const wantsToHear = (db: Db, userId: string): SQL =>
  not(
    exists(
      db
        .select({ one: sql`1` })
        .from(notificationMute)
        .where(
          and(eq(notificationMute.userId, userId), eq(notificationMute.projectId, project.id)),
        ),
    ),
  );
