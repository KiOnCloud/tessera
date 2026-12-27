import type { GlossaryKind, GlossaryTerm } from "@tessera/core/qa/index";
import { and, eq } from "drizzle-orm";
import { runBatch, type Statement } from "../db/batch";
import { chunkRows } from "../db/chunk";
import { glossaryTerm, glossaryTranslation } from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import type { Project } from "./projects";

const GLOSSARY_TRANSLATION_COLUMNS = 3;

export type GlossaryEntry = GlossaryTerm & { id: string; note: string | null };

export type TermInput = {
  term: string;
  kind: GlossaryKind;
  caseSensitive: boolean;
  note: string | null;
  translations: Readonly<Record<string, string>>;
};

export async function listGlossary(db: Db, target: Project): Promise<GlossaryEntry[]> {
  const rows = await db
    .select({
      id: glossaryTerm.id,
      term: glossaryTerm.term,
      kind: glossaryTerm.kind,
      caseSensitive: glossaryTerm.caseSensitive,
      note: glossaryTerm.note,
      lang: glossaryTranslation.lang,
      text: glossaryTranslation.text,
    })
    .from(glossaryTerm)
    .leftJoin(glossaryTranslation, eq(glossaryTranslation.termId, glossaryTerm.id))
    .where(eq(glossaryTerm.projectId, target.id))
    .orderBy(glossaryTerm.term, glossaryTerm.id);

  const entries = new Map<string, GlossaryEntry & { translations: Record<string, string> }>();
  for (const { lang, text, ...row } of rows) {
    const known = entries.get(row.id) ?? { ...row, translations: {} };
    if (lang !== null && text !== null && target.languages.includes(lang)) {
      known.translations[lang] = text;
    }
    entries.set(row.id, known);
  }
  return [...entries.values()];
}

function normalise(target: Project, input: TermInput): TermInput {
  const term = input.term.trim();
  if (term === "") {
    throw new Refusal(400, "A glossary term cannot be empty.");
  }
  const translations =
    input.kind === "keep"
      ? {}
      : Object.fromEntries(
          Object.entries(input.translations)
            .map(([lang, text]) => [lang, text.trim()] as const)
            .filter(([lang, text]) => text !== "" && target.languages.includes(lang)),
        );
  return { ...input, term, note: input.note?.trim() || null, translations };
}

async function refuseDuplicate(
  db: Db,
  target: Project,
  term: string,
  exceptId?: string,
): Promise<void> {
  const [taken] = await db
    .select({ id: glossaryTerm.id })
    .from(glossaryTerm)
    .where(and(eq(glossaryTerm.projectId, target.id), eq(glossaryTerm.term, term)));
  if (taken !== undefined && taken.id !== exceptId) {
    throw new Refusal(409, `"${term}" is already in the glossary.`);
  }
}

function translationInserts(db: Db, termId: string, translations: TermInput["translations"]) {
  const rows = Object.entries(translations).map(([lang, text]) => ({ termId, lang, text }));
  return chunkRows(rows, GLOSSARY_TRANSLATION_COLUMNS).map((chunk) =>
    db.insert(glossaryTranslation).values(chunk),
  );
}

export async function createTerm(
  db: Db,
  target: Project,
  input: TermInput,
): Promise<GlossaryEntry> {
  const entry = { id: crypto.randomUUID(), ...normalise(target, input) };
  await refuseDuplicate(db, target, entry.term);
  await runBatch(db, [
    db.insert(glossaryTerm).values({
      id: entry.id,
      projectId: target.id,
      term: entry.term,
      kind: entry.kind,
      caseSensitive: entry.caseSensitive,
      note: entry.note,
    }),
    ...translationInserts(db, entry.id, entry.translations),
  ]);
  return entry;
}

async function requireTerm(db: Db, target: Project, termId: string): Promise<void> {
  const [found] = await db
    .select({ id: glossaryTerm.id })
    .from(glossaryTerm)
    .where(and(eq(glossaryTerm.id, termId), eq(glossaryTerm.projectId, target.id)));
  if (found === undefined) {
    throw new Refusal(404, "This glossary term does not exist, or it was deleted.");
  }
}

export async function updateTerm(
  db: Db,
  target: Project,
  termId: string,
  input: TermInput,
): Promise<GlossaryEntry> {
  await requireTerm(db, target, termId);
  const entry = { id: termId, ...normalise(target, input) };
  await refuseDuplicate(db, target, entry.term, termId);
  const statements: Statement[] = [
    db
      .update(glossaryTerm)
      .set({
        term: entry.term,
        kind: entry.kind,
        caseSensitive: entry.caseSensitive,
        note: entry.note,
      })
      .where(eq(glossaryTerm.id, termId)),
    db.delete(glossaryTranslation).where(eq(glossaryTranslation.termId, termId)),
    ...translationInserts(db, termId, entry.translations),
  ];
  await runBatch(db, statements);
  return entry;
}

export async function deleteTerm(db: Db, target: Project, termId: string): Promise<void> {
  await requireTerm(db, target, termId);
  await runBatch(db, [
    db.delete(glossaryTranslation).where(eq(glossaryTranslation.termId, termId)),
    db.delete(glossaryTerm).where(eq(glossaryTerm.id, termId)),
  ]);
}
