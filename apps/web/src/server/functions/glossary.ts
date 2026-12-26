import { createServerFn } from "@tanstack/react-start";
import { GLOSSARY_KINDS } from "@tessera/core/qa/index";
import { can } from "../authz";
import { guarded } from "../guard";
import { fields, flag, oneOf, optionalText, text, textByLanguage } from "../input";
import { platform } from "../platform";
import {
  createTerm,
  deleteTerm,
  type GlossaryEntry,
  listGlossary,
  type TermInput,
  updateTerm,
} from "../repo/glossary";
import { requireProject } from "../repo/projects";

export type GlossaryPage = { terms: GlossaryEntry[]; canManage: boolean };

const slugOf = (body: Record<string, unknown>) => ({ slug: text(body.slug, "Project", 60) });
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
  .validator((input: unknown) => slugOf(fields(input)))
  .handler(
    guarded("glossary.list", async ({ data, membership }): Promise<GlossaryPage> => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      return {
        terms: await listGlossary(platform.db, project),
        canManage: can(membership.role, "glossary.update"),
      };
    }),
  );

export const createTermFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return { ...slugOf(body), term: termOf(body) };
  })
  .handler(
    guarded("glossary.update", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      return createTerm(platform.db, project, data.term);
    }),
  );

export const updateTermFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return { ...slugOf(body), ...termIdOf(body), term: termOf(body) };
  })
  .handler(
    guarded("glossary.update", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      return updateTerm(platform.db, project, data.termId, data.term);
    }),
  );

export const deleteTermFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return { ...slugOf(body), ...termIdOf(body) };
  })
  .handler(
    guarded("glossary.update", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      await deleteTerm(platform.db, project, data.termId);
    }),
  );
