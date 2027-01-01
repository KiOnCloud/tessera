import { type FileFormatId, isFileFormatId } from "@tessera/core/formats/types";
import { and, eq, max } from "drizzle-orm";
import { runBatch } from "../db/batch";
import { project, projectLanguage } from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import { slugify, uniqueSlug } from "../slug";

export const MAX_TARGET_LANGUAGES = 60;

export type Project = {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  sourceLang: string;
  fileFormat: FileFormatId;
  languages: string[];
  memoryFill: boolean;
  sharesMemory: boolean;
};

export type NewProject = {
  workspaceId: string;
  name: string;
  sourceLang: string;
  fileFormat: FileFormatId;
  languages: readonly string[];
};

const formatOf = (value: string): FileFormatId => {
  if (!isFileFormatId(value)) {
    throw new Error(`stored file format "${value}" is not one of the known formats`);
  }
  return value;
};

const sameLanguage = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function checkTargets(sourceLang: string, languages: readonly string[]): void {
  if (languages.some((lang) => sameLanguage(lang, sourceLang))) {
    throw new Refusal(
      400,
      `${sourceLang} is the source language, so it cannot also be a target language.`,
    );
  }
  if (languages.length > MAX_TARGET_LANGUAGES) {
    throw new Refusal(400, `A project can have at most ${MAX_TARGET_LANGUAGES} target languages.`);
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
      lang: projectLanguage.lang,
    })
    .from(project)
    .leftJoin(projectLanguage, eq(projectLanguage.projectId, project.id))
    .where(eq(project.workspaceId, workspaceId))
    .orderBy(project.name, project.id, projectLanguage.position);

  const projects = new Map<string, Project>();
  for (const { lang, fileFormat, ...row } of rows) {
    const known = projects.get(row.id) ?? {
      ...row,
      fileFormat: formatOf(fileFormat),
      languages: [],
    };
    if (lang !== null) known.languages.push(lang);
    projects.set(row.id, known);
  }
  return [...projects.values()];
}

export async function findProject(
  db: Db,
  workspaceId: string,
  slug: string,
): Promise<Project | null> {
  const projects = await listProjects(db, workspaceId);
  return projects.find((entry) => entry.slug === slug) ?? null;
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

export async function requireProject(db: Db, workspaceId: string, slug: string): Promise<Project> {
  const found = await findProject(db, workspaceId, slug);
  if (found === null) {
    throw new Refusal(404, "This project does not exist in the selected workspace.");
  }
  return found;
}

export async function createProject(db: Db, input: NewProject, now: Date): Promise<Project> {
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
  if (languages.length === 0) {
    await insertProject;
    return created;
  }
  await db.batch([
    insertProject,
    db
      .insert(projectLanguage)
      .values(languages.map((lang, position) => ({ projectId: created.id, lang, position }))),
  ]);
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
    throw new Refusal(409, `${lang} is already a target language of this project.`);
  }
  checkTargets(target.sourceLang, [...target.languages, lang]);
  const [last] = await db
    .select({ position: max(projectLanguage.position) })
    .from(projectLanguage)
    .where(eq(projectLanguage.projectId, target.id));
  await db
    .insert(projectLanguage)
    .values({ projectId: target.id, lang, position: (last?.position ?? -1) + 1 });
}

export async function removeProjectLanguage(db: Db, target: Project, lang: string): Promise<void> {
  if (!target.languages.includes(lang)) {
    throw new Refusal(404, `${lang} is not a target language of this project.`);
  }
  await db
    .delete(projectLanguage)
    .where(and(eq(projectLanguage.projectId, target.id), eq(projectLanguage.lang, lang)));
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
    throw new Refusal(404, `${unknown} is not a target language of this project.`);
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
