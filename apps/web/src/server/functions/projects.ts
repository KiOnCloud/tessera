import { createServerFn } from "@tanstack/react-start";
import { FILE_FORMAT_IDS } from "@tessera/core/formats/types";
import { can } from "../authz";
import { guarded } from "../guard";
import { fields, language, languageList, oneOf, text } from "../input";
import { runJobsSoon } from "../jobs/due";
import { platform } from "../platform";
import { deleteProject } from "../repo/deletion";
import {
  addProjectLanguage,
  createProject,
  type Project,
  removeProjectLanguage,
  renameProject,
  requireProject,
} from "../repo/projects";
import { type Coverage, getCoverage } from "../repo/strings";

const PROJECT_NAME_LENGTH = 80;

export type ProjectPage = { project: Project; canManage: boolean; canDelete: boolean };

const slugOf = (input: unknown) => ({ slug: text(fields(input).slug, "Project", 60) });

export const getProjectFn = createServerFn({ method: "GET" })
  .validator(slugOf)
  .handler(
    guarded("project.list", async ({ data, membership }): Promise<ProjectPage> => {
      return {
        project: await requireProject(platform.db, membership.workspaceId, data.slug),
        canManage: can(membership.role, "project.update"),
        canDelete: can(membership.role, "project.delete"),
      };
    }),
  );

export const getCoverageFn = createServerFn({ method: "GET" })
  .validator(slugOf)
  .handler(
    guarded("string.list", async ({ data, membership }): Promise<Coverage[]> => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      return getCoverage(platform.db, project);
    }),
  );

export const createProjectFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      name: text(body.name, "Project name", PROJECT_NAME_LENGTH),
      sourceLang: language(body.sourceLang, "Source language"),
      fileFormat: oneOf(body.fileFormat, FILE_FORMAT_IDS, "File format"),
      languages: languageList(body.languages, "Target languages"),
    };
  })
  .handler(
    guarded("project.create", async ({ data, membership }) => {
      const created = await createProject(
        platform.db,
        { ...data, workspaceId: membership.workspaceId },
        new Date(),
      );
      return { slug: created.slug };
    }),
  );

export const renameProjectFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({
    ...slugOf(input),
    name: text(fields(input).name, "Project name", PROJECT_NAME_LENGTH),
  }))
  .handler(
    guarded("project.update", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      await renameProject(platform.db, project, data.name);
    }),
  );

export const deleteProjectFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({
    ...slugOf(input),
    name: text(fields(input).name, "Project name", PROJECT_NAME_LENGTH),
  }))
  .handler(
    guarded("project.delete", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      await deleteProject(platform.db, project, data.name, new Date());
      runJobsSoon();
    }),
  );

const languageOfProject = (input: unknown) => ({
  ...slugOf(input),
  lang: language(fields(input).lang, "Language"),
});

export const addProjectLanguageFn = createServerFn({ method: "POST" })
  .validator(languageOfProject)
  .handler(
    guarded("project.update", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      await addProjectLanguage(platform.db, project, data.lang);
    }),
  );

export const removeProjectLanguageFn = createServerFn({ method: "POST" })
  .validator(languageOfProject)
  .handler(
    guarded("project.update", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      await removeProjectLanguage(platform.db, project, data.lang);
    }),
  );
