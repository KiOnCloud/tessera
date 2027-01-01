import { createServerFn } from "@tanstack/react-start";
import { GLOSSARY_KINDS } from "@tessera/core/qa/index";
import { canInProject } from "../authz";
import { guardedProject } from "../guard";
import {
  fields,
  flag,
  oneOf,
  optionalText,
  type ProjectInput,
  slugOf,
  text,
  textByLanguage,
} from "../input";
import { platform } from "../platform";
import {
  createTerm,
  deleteTerm,
  type GlossaryEntry,
  listGlossary,
  type TermInput,
  updateTerm,
} from "../repo/glossary";

export type GlossaryPage = { terms: GlossaryEntry[]; canManage: boolean };

const termIdOf = (body: Record<string, unknown>) => ({ termId: text(body.termId, "Term", 60) });

function termOf(body: Record<string, unknown>): TermInput {
  return {
    term: text(body.term, "Term", 200),
    kind: oneOf(body.kind, GLOSSARY_KINDS, "Rule"),
    caseSensitive: flag(body.caseSensitive, "Match case"),
    note: optionalText(body.note, "Note", 500),
    translations: textByLanguage(body.translations ?? {}, "Translations", 500),
  };
}

export const getGlossaryFn = createServerFn({ method: "GET" })
  .validator((input: ProjectInput) => slugOf(input))
  .handler(
    guardedProject(
      "glossary.list",
      async ({ membership, project, access }): Promise<GlossaryPage> => {
        return {
          terms: await listGlossary(platform.db, project),
          canManage: canInProject(membership.role, access, "glossary.update"),
        };
      },
    ),
  );

export const createTermFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return { ...slugOf(input), term: termOf(body) };
  })
  .handler(
    guardedProject("glossary.update", async ({ data, project }) => {
      return createTerm(platform.db, project, data.term);
    }),
  );

export const updateTermFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return { ...slugOf(input), ...termIdOf(body), term: termOf(body) };
  })
  .handler(
    guardedProject("glossary.update", async ({ data, project }) => {
      return updateTerm(platform.db, project, data.termId, data.term);
    }),
  );

export const deleteTermFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return { ...slugOf(input), ...termIdOf(body) };
  })
  .handler(
    guardedProject("glossary.update", async ({ data, project }) => {
      await deleteTerm(platform.db, project, data.termId);
    }),
  );
