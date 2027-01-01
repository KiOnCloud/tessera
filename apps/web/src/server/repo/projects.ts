import { type FormatId, isFormatId } from "@tessera/core/formats/types";
import { type CheckSettings, keepCheckSettings } from "@tessera/core/qa/index";
import { and, eq, isNull, max } from "drizzle-orm";
import { type Access, accessTo, type Membership } from "../authz";
import { runBatch, type Statement } from "../db/batch";
import { project, projectAccess, projectLanguage } from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import { slugify, uniqueSlug } from "../slug";
import { runLanguageBatch } from "./word-count";

export const MAX_TARGET_LANGUAGES = 60;

export type Project = {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  sourceLang: string;
  fileFormat: FormatId;
  languages: string[];
  memoryFill: boolean;
  sharesMemory: boolean;
  autoDraft: boolean;
  showsScreensToAi: boolean;
  checks: CheckSettings;
  languageChecks: Record<string, CheckSettings>;
  memoryProjects: readonly string[] | null;
};

export type NewProject = {
  workspaceId: string;
  name: string;
  sourceLang: string;
  fileFormat: FormatId;
  languages: readonly string[];
};

const formatOf = (value: string): FormatId => {
  if (!isFormatId(value)) {
    throw new Error(`stored file format "${value}" is not one of the known formats`);
  }
  return value;
};

const sameLanguage = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function checkTargets(sourceLang: string, languages: readonly string[]): void {
  if (languages.some((lang) => sameLanguage(lang, sourceLang))) {
    throw new Refusal(400, "refusal.sourceAsTarget", { lang: sourceLang });
  }
  if (languages.length > MAX_TARGET_LANGUAGES) {
    throw new Refusal(400, "refusal.tooManyTargets", { max: MAX_TARGET_LANGUAGES });
  }
}

export async function listProjects(db: Db, workspaceId: string): Promise<Project[]> {
  const rows = await db
    .select({
      id: project.id,
      workspaceId: project.workspaceId,
      name: project.name,
      slug: project.slug,
      sourceLang: project.sourceLang,
      fileFormat: project.fileFormat,
      memoryFill: project.memoryFill,
      sharesMemory: project.sharesMemory,
      autoDraft: project.autoDraft,
      showsScreensToAi: project.showsScreensToAi,
      checks: project.checks,
      lang: projectLanguage.lang,
      langChecks: projectLanguage.checks,
    })
    .from(project)
    .leftJoin(projectLanguage, eq(projectLanguage.projectId, project.id))
    .where(and(eq(project.workspaceId, workspaceId), isNull(project.deletedAt)))
    .orderBy(project.name, project.id, projectLanguage.position);

  const projects = new Map<string, Project>();
  for (const { lang, langChecks, fileFormat, ...row } of rows) {
    const known = projects.get(row.id) ?? {
      ...row,
      fileFormat: formatOf(fileFormat),
      checks: keepCheckSettings(row.checks),
      languages: [],
      languageChecks: {},
      memoryProjects: null,
    };
    if (lang !== null) {
      known.languages.push(lang);
      const checks = keepCheckSettings(langChecks);
      if (Object.keys(checks).length > 0) known.languageChecks[lang] = checks;
    }
    projects.set(row.id, known);
  }
  return [...projects.values()];
}

export type OpenProject = { project: Project; access: Access };

export async function listOpenProjects(db: Db, membership: Membership): Promise<OpenProject[]> {
  const projects = await listProjects(db, membership.workspaceId);
  const open = projects.flatMap((entry) => {
    const access = accessTo(membership, entry.id);
    return access === null ? [] : [{ project: entry, access }];
  });
  if (open.length === projects.length) return open;
  const memoryProjects = open.map((entry) => entry.project.id);
  return open.map(({ project: entry, access }) => ({
    project: { ...entry, memoryProjects },
    access,
  }));
}

export async function openProject(
  db: Db,
  membership: Membership,
  slug: string,
): Promise<OpenProject> {
  const open = await listOpenProjects(db, membership);
  const found = open.find((entry) => entry.project.slug === slug);
  if (found === undefined) {
    throw new Refusal(404, "refusal.projectGone");
  }
  return found;
}

export async function findProjectById(db: Db, projectId: string): Promise<Project | null> {
  const [owner] = await db
    .select({ workspaceId: project.workspaceId })
    .from(project)
    .where(eq(project.id, projectId));
  if (owner === undefined) return null;
  const projects = await listProjects(db, owner.workspaceId);
  return projects.find((entry) => entry.id === projectId) ?? null;
}

export async function createProject(
  db: Db,
  input: NewProject,
  now: Date,
  onlyVisibleTo?: string,
): Promise<Project> {
  const languages = [...new Set(input.languages)];
  checkTargets(input.sourceLang, languages);

  const existing = await db
    .select({ slug: project.slug })
    .from(project)
    .where(eq(project.workspaceId, input.workspaceId));
  const created: Project = {
    id: crypto.randomUUID(),
    workspaceId: input.workspaceId,
    name: input.name.trim(),
    slug: uniqueSlug(
      slugify(input.name),
      existing.map((row) => row.slug),
    ),
    sourceLang: input.sourceLang,
    fileFormat: input.fileFormat,
    languages,
    memoryFill: true,
    sharesMemory: false,
    autoDraft: false,
    showsScreensToAi: false,
    checks: {},
    languageChecks: {},
    memoryProjects: null,
  };

  const insertProject = db.insert(project).values({
    id: created.id,
    workspaceId: created.workspaceId,
    name: created.name,
    slug: created.slug,
    sourceLang: created.sourceLang,
    fileFormat: created.fileFormat,
    createdAt: now,
  });
  const statements: Statement[] = [insertProject];
  if (languages.length > 0) {
    statements.push(
      db
        .insert(projectLanguage)
        .values(languages.map((lang, position) => ({ projectId: created.id, lang, position }))),
    );
  }
  if (onlyVisibleTo !== undefined) {
    statements.push(
      db
        .insert(projectAccess)
        .values({ memberId: onlyVisibleTo, projectId: created.id, permission: "manage" }),
    );
  }
  await runBatch(db, statements);
  return created;
}

export async function renameProject(db: Db, target: Project, name: string): Promise<void> {
  await db
    .update(project)
    .set({ name: name.trim() })
    .where(and(eq(project.id, target.id), eq(project.workspaceId, target.workspaceId)));
}

export async function addProjectLanguage(db: Db, target: Project, lang: string): Promise<void> {
  if (target.languages.some((known) => sameLanguage(known, lang))) {
    throw new Refusal(409, "refusal.alreadyTarget", { lang });
  }
  checkTargets(target.sourceLang, [...target.languages, lang]);
  const [last] = await db
    .select({ position: max(projectLanguage.position) })
    .from(projectLanguage)
    .where(eq(projectLanguage.projectId, target.id));
  await runLanguageBatch(db, target, [
    db
      .insert(projectLanguage)
      .values({ projectId: target.id, lang, position: (last?.position ?? -1) + 1 }),
  ]);
}

export async function removeProjectLanguage(db: Db, target: Project, lang: string): Promise<void> {
  if (!target.languages.includes(lang)) {
    throw new Refusal(404, "refusal.notTarget", { lang });
  }
  await runLanguageBatch(db, target, [
    db
      .delete(projectLanguage)
      .where(and(eq(projectLanguage.projectId, target.id), eq(projectLanguage.lang, lang))),
  ]);
}

export type ProjectContext = { about: string | null; notes: Record<string, string> };

export async function readProjectContext(db: Db, target: Project): Promise<ProjectContext> {
  const [stored] = await db
    .select({ about: project.about })
    .from(project)
    .where(eq(project.id, target.id));
  const notes = await db
    .select({ lang: projectLanguage.lang, note: projectLanguage.note })
    .from(projectLanguage)
    .where(eq(projectLanguage.projectId, target.id))
    .orderBy(projectLanguage.position);
  return {
    about: stored?.about ?? null,
    notes: Object.fromEntries(
      notes.flatMap(({ lang, note }) => (note === null ? [] : [[lang, note]])),
    ),
  };
}

export async function saveProjectContext(
  db: Db,
  target: Project,
  context: { about: string | null; notes: Readonly<Record<string, string | null>> },
): Promise<void> {
  const unknown = Object.keys(context.notes).find((lang) => !target.languages.includes(lang));
  if (unknown !== undefined) {
    throw new Refusal(404, "refusal.notTarget", { lang: unknown });
  }
  await runBatch(db, [
    db.update(project).set({ about: context.about }).where(eq(project.id, target.id)),
    ...Object.entries(context.notes).map(([lang, note]) =>
      db
        .update(projectLanguage)
        .set({ note })
        .where(and(eq(projectLanguage.projectId, target.id), eq(projectLanguage.lang, lang))),
    ),
  ]);
}

export async function saveMemorySettings(
  db: Db,
  target: Project,
  settings: { memoryFill: boolean; sharesMemory: boolean },
): Promise<void> {
  await db.update(project).set(settings).where(eq(project.id, target.id));
}

export async function saveAutoDraft(
  db: Db,
  target: Pick<Project, "id">,
  autoDraft: boolean,
): Promise<void> {
  await db.update(project).set({ autoDraft }).where(eq(project.id, target.id));
}

export async function saveCheckSettings(
  db: Db,
  target: Project,
  input: { lang: string | null; checks: CheckSettings },
): Promise<void> {
  const checks = keepCheckSettings(input.checks);
  if (input.lang === null) {
    await db.update(project).set({ checks }).where(eq(project.id, target.id));
    return;
  }
  if (!target.languages.includes(input.lang)) {
    throw new Refusal(400, "refusal.notTargetOf", { lang: input.lang, project: target.name });
  }
  await db
    .update(projectLanguage)
    .set({ checks })
    .where(and(eq(projectLanguage.projectId, target.id), eq(projectLanguage.lang, input.lang)));
}
