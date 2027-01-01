import { createServerFn } from "@tanstack/react-start";
import { MAX_FILE_BYTES } from "@tessera/core/formats/types";
import { guarded } from "../guard";
import { fields, flag, language, optionalText, text, wholeText } from "../input";
import { platform } from "../platform";
import { forgetMemoryFile, importMemory, listMemoryFiles, suggestFromMemory } from "../repo/memory";
import {
  readProjectContext,
  requireProject,
  saveMemorySettings,
  saveProjectContext,
} from "../repo/projects";
import { getString } from "../repo/strings";

const SUGGESTIONS = 5;
export const ABOUT_LENGTH = 2000;
export const LANGUAGE_NOTE_LENGTH = 500;

const slugOf = (input: unknown) => ({ slug: text(fields(input).slug, "Project", 60) });

export const suggestFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      ...slugOf(body),
      keyId: text(body.keyId, "Key", 60),
      lang: language(body.lang, "Language"),
    };
  })
  .handler(
    guarded("memory.suggest", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      const row = await getString(platform.db, project, data.keyId);
      return suggestFromMemory(
        platform.db,
        project,
        { keyId: row.id, lang: data.lang, text: row.sourceText },
        SUGGESTIONS,
      );
    }),
  );

export const getMemoryFn = createServerFn({ method: "GET" })
  .validator(slugOf)
  .handler(
    guarded("memory.update", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      const [context, files] = await Promise.all([
        readProjectContext(platform.db, project),
        listMemoryFiles(platform.db, project),
      ]);
      return { context, files };
    }),
  );

export const saveProjectContextFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      ...slugOf(body),
      about: optionalText(body.about, "About this product", ABOUT_LENGTH),
      notes: Object.fromEntries(
        Object.entries(fields(body.notes)).map(([lang, note]) => [
          language(lang, "Language"),
          optionalText(note, `The note for ${lang}`, LANGUAGE_NOTE_LENGTH),
        ]),
      ),
    };
  })
  .handler(
    guarded("project.update", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      await saveProjectContext(platform.db, project, data);
    }),
  );

export const saveMemorySettingsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      ...slugOf(body),
      memoryFill: flag(body.memoryFill, "Fill new keys"),
      sharesMemory: flag(body.sharesMemory, "Share with other projects"),
    };
  })
  .handler(
    guarded("memory.update", async ({ data, membership }) => {
      const { slug, ...settings } = data;
      const project = await requireProject(platform.db, membership.workspaceId, slug);
      await saveMemorySettings(platform.db, project, settings);
    }),
  );

export const importMemoryFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      ...slugOf(body),
      filename: text(body.filename, "File name", 255),
      text: wholeText(body.text, "This file", MAX_FILE_BYTES),
    };
  })
  .handler(
    guarded("memory.update", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      return importMemory(platform.db, project, data, new Date());
    }),
  );

export const forgetMemoryFileFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({
    ...slugOf(input),
    filename: text(fields(input).filename, "File name", 255),
  }))
  .handler(
    guarded("memory.update", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      await forgetMemoryFile(platform.db, project, data.filename);
    }),
  );
