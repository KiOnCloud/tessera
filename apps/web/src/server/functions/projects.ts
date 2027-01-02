import { createServerFn } from "@tanstack/react-start";
import { FORMAT_IDS } from "@tessera/core/formats/types";
import { type Access, canInProject } from "../authz";
import { guarded, guardedProject } from "../guard";
import { fields, language, languageList, oneOf, type ProjectInput, slugOf, text } from "../input";
import { runJobsSoon } from "../jobs/due";
import { platform } from "../platform";
import { queueDrafts } from "../repo/auto-draft";
import { deleteProject } from "../repo/deletion";
import {
  addProjectLanguage,
  createProject,
  type Project,
  removeProjectLanguage,
  renameProject,
} from "../repo/projects";
import { type Coverage, getCoverage } from "../repo/strings";

const PROJECT_NAME_LENGTH = 80;

export type ProjectPage = { project: Project; access: Access; canDelete: boolean };

export const getProjectFn = createServerFn({ method: "GET" })
  .validator(slugOf)
  .handler(
    guardedProject(
      "project.read",
      async ({ membership, project, access }): Promise<ProjectPage> => ({
        project,
        access,
        canDelete: canInProject(membership.role, access, "project.delete"),
      }),
    ),
  );

export const getCoverageFn = createServerFn({ method: "GET" })
  .validator(slugOf)
  .handler(
    guardedProject("string.list", async ({ project }): Promise<Coverage[]> => {
      return getCoverage(platform.db, project);
    }),
  );

export const createProjectFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      name: text(body.name, "field.projectName", PROJECT_NAME_LENGTH),
      sourceLang: language(body.sourceLang, "field.sourceLanguage"),
      fileFormat: oneOf(body.fileFormat, FORMAT_IDS, "field.fileFormat"),
      languages: languageList(body.languages, "field.targetLanguages"),
    };
  })
  .handler(
    guarded("project.create", async ({ data, membership }) => {
      const created = await createProject(
        platform.db,
        { ...data, workspaceId: membership.workspaceId },
        new Date(),
        membership.chosenProjects === null ? undefined : membership.memberId,
      );
      return { slug: created.slug };
    }),
  );

export const renameProjectFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => ({
    ...slugOf(input),
    name: text(fields(input).name, "field.projectName", PROJECT_NAME_LENGTH),
  }))
  .handler(
    guardedProject("project.update", async ({ data, project }) => {
      await renameProject(platform.db, project, data.name);
    }),
  );

export const deleteProjectFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => ({
    ...slugOf(input),
    name: text(fields(input).name, "field.projectName", PROJECT_NAME_LENGTH),
  }))
  .handler(
    guardedProject("project.delete", async ({ data, project }) => {
      await deleteProject(platform.db, project, data.name, new Date());
      runJobsSoon();
    }),
  );

const languageOfProject = (input: ProjectInput) => ({
  ...slugOf(input),
  lang: language(fields(input).lang, "field.language"),
});

export const addProjectLanguageFn = createServerFn({ method: "POST" })
  .validator(languageOfProject)
  .handler(
    guardedProject("project.update", async ({ data, project }) => {
      await addProjectLanguage(platform.db, project, data.lang);
      await queueDrafts(platform.db, project, new Date());
    }),
  );

export const removeProjectLanguageFn = createServerFn({ method: "POST" })
  .validator(languageOfProject)
  .handler(
    guardedProject("project.update", async ({ data, project }) => {
      await removeProjectLanguage(platform.db, project, data.lang);
    }),
  );
