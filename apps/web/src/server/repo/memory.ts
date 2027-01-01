import type { ApiMemoryImport } from "@tessera/core/api";
import { matchLanguage } from "@tessera/core/memory/languages";
import { LEAST_SIMILARITY, probesFor, similarityTo } from "@tessera/core/memory/similarity";
import {
  readTmx,
  TMX_TRANSLATIONS_PER_FILE,
  TmxError,
  type TmxUnit,
  writeTmx,
} from "@tessera/core/memory/tmx";
import { and, count, desc, eq, sql } from "drizzle-orm";
import { untranslated } from "~/i18n/text";
import { runBatch } from "../db/batch";
import { memoryEntry } from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import { hashSource } from "../source-hash";
import type { Project } from "./projects";

const CANDIDATES = 200;
const ENTRIES_PER_STATEMENT = 500;

export type Remembered = { text: string | null };

export const memoryKey = (sourceHash: string, lang: string) => `${sourceHash} ${lang}`;

const projectsInMemory = (target: Project) => sql`(select id from project
  where workspace_id = ${target.workspaceId} and source_lang = ${target.sourceLang}
    and (id = ${target.id} or (shares_memory = 1 and ${target.sharesMemory ? 1 : 0} = 1${
      target.memoryProjects === null
        ? sql``
        : sql` and id in (select value from json_each(${JSON.stringify(target.memoryProjects)}))`
    })))`;

export async function recall(
  db: Db,
  target: Project,
  wanted: { hashes: readonly string[]; languages: readonly string[] },
): Promise<Map<string, Remembered>> {
  const hashes = JSON.stringify([...new Set(wanted.hashes)]);
  const languages = JSON.stringify(wanted.languages);
  const rows = await db.all<{ hash: string; lang: string; text: string; answers: number }>(sql`
    select hash, lang, min(text) as text, count(distinct text) as answers from (
      select known.source_hash as hash, held.lang as lang, held.text as text
      from string_key known
      join translation held on held.key_id = known.id
      where known.source_hash in (select value from json_each(${hashes}))
        and known.project_id in ${projectsInMemory(target)}
        and known.deleted_at is null
        and held.lang in (select value from json_each(${languages}))
        and held.status = 'approved' and held.stale = 0
      union all
      select entry.source_hash, entry.lang, entry.text from memory_entry entry
      where entry.project_id in ${projectsInMemory(target)}
        and entry.lang in (select value from json_each(${languages}))
        and entry.source_hash in (select value from json_each(${hashes}))
    ) group by hash, lang`);
  return new Map(
    rows.map(({ hash, lang, text, answers }) => [
      memoryKey(hash, lang),
      { text: Number(answers) === 1 ? text : null },
    ]),
  );
}

export type Suggestion = {
  source: string;
  text: string;
  similarity: number;
  from: { kind: "key"; project: string; key: string } | { kind: "file"; name: string };
};

type Candidate = {
  source: string;
  text: string;
  project: string;
  key: string | null;
  file: string | null;
};

export async function suggestFromMemory(
  db: Db,
  target: Project,
  at: { text: string; lang: string; keyId: string },
  limit: number,
): Promise<Suggestion[]> {
  const probes = probesFor(at.text);
  if (probes === null) return [];
  const hits = sql.join(
    probes.pieces.map((piece) => sql`(instr(lower(source_text), ${piece}) > 0)`),
    sql` + `,
  );
  const fits = sql`length(source_text) between ${probes.shortest} and ${probes.longest}`;
  const candidates = await db.all<Candidate>(sql`
    with known as materialized (
      select id, project_id, name, source_text, ${hits} as hits
      from string_key
      where project_id in ${projectsInMemory(target)} and deleted_at is null
        and id <> ${at.keyId} and ${fits}
    ), entry as materialized (
      select project_id, source_text, text, file_name, updated_at, ${hits} as hits
      from memory_entry
      where project_id in ${projectsInMemory(target)} and lang = ${at.lang} and ${fits}
    )
    select found.source, found.text, owner.name as project, found.key, found.file from (
      select known.source_text as source, held.text as text, known.project_id as project_id,
        known.name as key, null as file, held.updated_at as updated_at, known.hits as hits
      from known join translation held on held.key_id = known.id and held.lang = ${at.lang}
      where known.hits >= ${probes.leastShared} and held.status = 'approved' and held.stale = 0
      union all
      select source_text, text, project_id, null, file_name, updated_at, hits from entry
      where hits >= ${probes.leastShared}
    ) found join project owner on owner.id = found.project_id
    order by found.hits * 1.0 / (length(found.source) + ${at.text.length}) desc,
      found.updated_at desc
    limit ${CANDIDATES}`);

  const similarity = similarityTo(at.text);
  const best = new Map<string, Suggestion>();
  for (const { source, text, project, key, file } of candidates) {
    const score = similarity(source);
    if (score < LEAST_SIMILARITY || (best.get(text)?.similarity ?? 0) >= score) continue;
    best.set(text, {
      source,
      text,
      similarity: score,
      from: file === null ? { kind: "key", project, key: key ?? "" } : { kind: "file", name: file },
    });
  }
  return [...best.values()].sort((a, b) => b.similarity - a.similarity).slice(0, limit);
}

function parse(text: string, sourceLang: string) {
  try {
    return readTmx(text, sourceLang);
  } catch (error) {
    if (error instanceof TmxError) throw new Refusal(400, untranslated(error.message));
    throw error;
  }
}

export async function importMemory(
  db: Db,
  target: Project,
  file: { filename: string; text: string },
  now: Date,
): Promise<ApiMemoryImport> {
  const { units, skipped: unread } = parse(file.text, target.sourceLang);
  const skipped: ApiMemoryImport["skipped"] = { ...unread };
  const entries = new Map<string, readonly [string, string, string, string]>();
  for (const unit of units) {
    const hash = await hashSource(unit.source);
    for (const { lang: written, text } of unit.translations) {
      const lang = matchLanguage(written, target.languages);
      if (lang === null) skipped["other-language"] = (skipped["other-language"] ?? 0) + 1;
      else entries.set(memoryKey(hash, lang), [lang, hash, unit.source, text]);
    }
  }
  const rows = [...entries.values()];
  for (let start = 0; start < rows.length; start += ENTRIES_PER_STATEMENT) {
    const part = JSON.stringify(rows.slice(start, start + ENTRIES_PER_STATEMENT));
    await runBatch(db, [
      db
        .insert(memoryEntry)
        .select(
          sql`select ${target.id}, json_extract(value, '$[0]'), json_extract(value, '$[1]'),
            json_extract(value, '$[2]'), json_extract(value, '$[3]'), ${file.filename},
            ${now.getTime()} from json_each(${part}) where true`,
        )
        .onConflictDoUpdate({
          target: [memoryEntry.projectId, memoryEntry.lang, memoryEntry.sourceHash],
          set: {
            text: sql`excluded.text`,
            fileName: sql`excluded.file_name`,
            updatedAt: sql`excluded.updated_at`,
          },
        }),
    ]);
  }
  return { saved: rows.length, skipped };
}

export type MemoryFile = { name: string; entries: number; importedAt: Date };

export async function listMemoryFiles(db: Db, target: Project): Promise<MemoryFile[]> {
  const importedAt = sql<number>`max(${memoryEntry.updatedAt})`;
  const rows = await db
    .select({ name: memoryEntry.fileName, entries: count(), importedAt })
    .from(memoryEntry)
    .where(eq(memoryEntry.projectId, target.id))
    .groupBy(memoryEntry.fileName)
    .orderBy(desc(importedAt), memoryEntry.fileName);
  return rows.map((row) => ({ ...row, importedAt: new Date(Number(row.importedAt)) }));
}

export async function forgetMemoryFile(db: Db, target: Project, name: string): Promise<void> {
  await db
    .delete(memoryEntry)
    .where(and(eq(memoryEntry.projectId, target.id), eq(memoryEntry.fileName, name)));
}

const ownMemory = (target: Project) => sql`select hash, source, lang, text from (
  select *, row_number() over (
    partition by hash, lang order by own desc, updated_at desc, text
  ) as place from (
    select known.source_hash as hash, known.source_text as source, held.lang as lang,
      held.text as text, held.updated_at as updated_at, 1 as own
    from string_key known join translation held on held.key_id = known.id
    where known.project_id = ${target.id} and known.deleted_at is null
      and held.status = 'approved' and held.stale = 0
      and held.lang in (select value from json_each(${JSON.stringify(target.languages)}))
    union all
    select source_hash, source_text, lang, text, updated_at, 0 from memory_entry
    where project_id = ${target.id}
  )
) where place = 1`;

export type MemoryPart = { name: string; text: string; parts: number };

export async function exportMemory(db: Db, target: Project, part: number): Promise<MemoryPart> {
  const [total] = await db.all<{ entries: number }>(
    sql`select count(*) as entries from (${ownMemory(target)})`,
  );
  const parts = Math.max(1, Math.ceil(Number(total?.entries ?? 0) / TMX_TRANSLATIONS_PER_FILE));
  if (part > parts) {
    throw new Refusal(404, "refusal.memoryParts", { parts });
  }
  const rows = await db.all<{ hash: string; source: string; lang: string; text: string }>(
    sql`${ownMemory(target)} order by source, hash, lang
      limit ${TMX_TRANSLATIONS_PER_FILE} offset ${(part - 1) * TMX_TRANSLATIONS_PER_FILE}`,
  );
  const units = new Map<string, TmxUnit>();
  for (const { hash, source, lang, text } of rows) {
    const unit = units.get(hash) ?? { source, sourceLang: target.sourceLang, translations: [] };
    unit.translations.push({ lang, text });
    units.set(hash, unit);
  }
  return {
    name: parts === 1 ? `${target.slug}.tmx` : `${target.slug}-${part}.tmx`,
    text: writeTmx([...units.values()], target.sourceLang),
    parts,
  };
}
