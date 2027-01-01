import { createServerFn } from "@tanstack/react-start";
import { MAX_FILE_BYTES } from "@tessera/core/formats/types";
import { guardedProject } from "../guard";
import {
  fields,
  flag,
  language,
  optionalText,
  type ProjectInput,
  slugOf,
  text,
  wholeText,
} from "../input";
import { platform } from "../platform";
import { forgetMemoryFile, importMemory, listMemoryFiles, suggestFromMemory } from "../repo/memory";
import { readProjectContext, saveMemorySettings, saveProjectContext } from "../repo/projects";
import { getString } from "../repo/strings";

const SUGGESTIONS = 5;
export const ABOUT_LENGTH = 2000;
export const LANGUAGE_NOTE_LENGTH = 500;

export const suggestFn = createServerFn({ method: "GET" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      ...slugOf(input),
      keyId: text(body.keyId, "field.key", 60),
      lang: language(body.lang, "field.language"),
    };
  })
  .handler(
    guardedProject("memory.suggest", async ({ data, project }) => {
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
    guardedProject("memory.update", async ({ project }) => {
      const [context, files] = await Promise.all([
        readProjectContext(platform.db, project),
        listMemoryFiles(platform.db, project),
      ]);
      return { context, files };
    }),
  );

export const saveProjectContextFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      ...slugOf(input),
      about: optionalText(body.about, "field.about", ABOUT_LENGTH),
      notes: Object.fromEntries(
        Object.entries(fields(body.notes)).map(([lang, note]) => [
          language(lang, "field.language"),
          optionalText(note, { key: "field.noteFor", values: { lang } }, LANGUAGE_NOTE_LENGTH),
        ]),
      ),
    };
  })
  .handler(
    guardedProject("project.update", async ({ data, project }) => {
      await saveProjectContext(platform.db, project, data);
    }),
  );

export const saveMemorySettingsFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      ...slugOf(input),
      memoryFill: flag(body.memoryFill, "field.fillNewKeys"),
      sharesMemory: flag(body.sharesMemory, "field.shareWithOthers"),
    };
  })
  .handler(
    guardedProject("memory.update", async ({ data, project }) => {
      const { slug, ...settings } = data;
      await saveMemorySettings(platform.db, project, settings);
    }),
  );

export const importMemoryFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      ...slugOf(input),
      filename: text(body.filename, "field.fileName", 255),
      text: wholeText(body.text, "field.thisFile", MAX_FILE_BYTES),
    };
  })
  .handler(
    guardedProject("memory.update", async ({ data, project }) => {
      return importMemory(platform.db, project, data, new Date());
    }),
  );

export const forgetMemoryFileFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => ({
    ...slugOf(input),
    filename: text(fields(input).filename, "field.fileName", 255),
  }))
  .handler(
    guardedProject("memory.update", async ({ data, project }) => {
      await forgetMemoryFile(platform.db, project, data.filename);
    }),
  );
