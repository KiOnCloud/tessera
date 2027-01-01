import type { ApiChecks, CheckFinding } from "@tessera/core/api";
import {
  blockingErrors,
  type Check,
  type CheckId,
  type ChecksInput,
  fixText,
  type IgnoredFinding,
  isConfigurable,
  levelsFor,
  runChecks,
  syntaxForFormat,
} from "@tessera/core/qa/index";
import { and, desc, eq, isNull } from "drizzle-orm";
import { ignoredFinding, stringKey, translation, user } from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import { listGlossary } from "./glossary";
import type { Project } from "./projects";
import { afterCursor, type Cursor, inJson } from "./string-filter";

const TILES_PER_SCAN = 2000;
const MOST_KEYS_PER_SCAN = 500;
const IGNORED_LIMIT = 200;

export type CheckedText = {
  keyId: string;
  source: string;
  maxLength: number | null;
  lang: string;
  text: string;
};

export type Checker = {
  run: (at: CheckedText) => Check[];
  errors: (at: CheckedText) => string[];
  fix: (at: CheckedText, only?: readonly CheckId[]) => string | null;
};

const tileId = (at: { keyId: string; lang: string }) => `${at.keyId} ${at.lang}`;

export async function readIgnored(
  db: Db,
  keyIds: readonly string[],
): Promise<Map<string, Record<string, IgnoredFinding[]>>> {
  const rows = await db
    .select({
      keyId: ignoredFinding.keyId,
      lang: ignoredFinding.lang,
      check: ignoredFinding.check,
      detail: ignoredFinding.detail,
    })
    .from(ignoredFinding)
    .where(inJson(ignoredFinding.keyId, keyIds));
  const byKey = new Map<string, Record<string, IgnoredFinding[]>>();
  for (const { keyId, lang, ...finding } of rows) {
    const ofKey = byKey.get(keyId) ?? {};
    ofKey[lang] = [...(ofKey[lang] ?? []), finding];
    byKey.set(keyId, ofKey);
  }
  return byKey;
}

export async function readChecker(
  db: Db,
  target: Project,
  keyIds: readonly string[],
): Promise<Checker> {
  const [glossary, ignored] = await Promise.all([
    listGlossary(db, target),
    readIgnored(db, keyIds),
  ]);
  const inputOf = (at: CheckedText): ChecksInput => ({
    source: at.source,
    target: at.text,
    lang: at.lang,
    sourceLang: target.sourceLang,
    maxLength: at.maxLength,
    glossary,
    syntax: syntaxForFormat(target.fileFormat),
    levels: levelsFor(target.checks, target.languageChecks[at.lang]),
    ignored: ignored.get(at.keyId)?.[at.lang] ?? [],
  });
  const run = (at: CheckedText) => (at.text.trim() === "" ? [] : runChecks(inputOf(at)));
  return {
    run,
    errors: (at) => blockingErrors(run(at)),
    fix: (at, only) => (at.text.trim() === "" ? null : fixText(inputOf(at), only)),
  };
}

export async function listFindings(
  db: Db,
  target: Project,
  query: { languages: readonly string[]; cursor: Cursor | null },
): Promise<Omit<ApiChecks, "nextCursor"> & { nextCursor: Cursor | null }> {
  const languages = target.languages.filter((lang) => query.languages.includes(lang));
  if (languages.length === 0) return { findings: [], checked: 0, nextCursor: null };
  const limit = Math.min(
    MOST_KEYS_PER_SCAN,
    Math.max(1, Math.floor(TILES_PER_SCAN / languages.length)),
  );
  const found = await db
    .select({
      id: stringKey.id,
      namespace: stringKey.namespace,
      name: stringKey.name,
      source: stringKey.sourceText,
      maxLength: stringKey.maxLength,
    })
    .from(stringKey)
    .where(
      and(
        eq(stringKey.projectId, target.id),
        isNull(stringKey.deletedAt),
        query.cursor === null ? undefined : afterCursor(query.cursor),
      ),
    )
    .orderBy(stringKey.name, stringKey.id)
    .limit(limit + 1);
  const keys = found.slice(0, limit);
  const last = keys.at(-1);
  const keyIds = keys.map((key) => key.id);
  const [checker, tiles] = await Promise.all([
    readChecker(db, target, keyIds),
    db
      .select({
        keyId: translation.keyId,
        lang: translation.lang,
        text: translation.text,
        status: translation.status,
      })
      .from(translation)
      .where(and(inJson(translation.keyId, keyIds), inJson(translation.lang, languages))),
  ]);
  const byTile = new Map(tiles.map((tile) => [tileId(tile), tile]));
  const findings: CheckFinding[] = [];
  let checked = 0;
  for (const key of keys) {
    for (const lang of languages) {
      const tile = byTile.get(tileId({ keyId: key.id, lang }));
      if (tile === undefined || tile.text.trim() === "") continue;
      checked++;
      for (const check of checker.run({ ...key, keyId: key.id, lang, text: tile.text })) {
        if (check.ok) continue;
        findings.push({
          keyId: key.id,
          key: key.name,
          namespace: key.namespace,
          lang,
          text: tile.text,
          status: tile.status,
          check: check.check,
          level: check.level,
          message: check.message,
          detail: check.detail ?? "",
          fixable: check.fix !== undefined,
        });
      }
    }
  }
  return {
    findings,
    checked,
    nextCursor: found.length > limit && last ? { name: last.name, id: last.id } : null,
  };
}

export type FindingRef = { keyId: string; lang: string } & IgnoredFinding;

export async function ignoreFinding(
  db: Db,
  target: Project,
  at: FindingRef,
  by: { actorId: string; mayIgnoreErrors: boolean; now: Date },
): Promise<void> {
  if (!isConfigurable(at.check)) {
    throw new Refusal(400, "Placeholders and plural syntax cannot be ignored. Correct the text.");
  }
  const [tile] = await db
    .select({
      source: stringKey.sourceText,
      maxLength: stringKey.maxLength,
      text: translation.text,
    })
    .from(translation)
    .innerJoin(stringKey, eq(stringKey.id, translation.keyId))
    .where(
      and(
        eq(stringKey.projectId, target.id),
        isNull(stringKey.deletedAt),
        eq(translation.keyId, at.keyId),
        eq(translation.lang, at.lang),
      ),
    );
  const checker = await readChecker(db, target, [at.keyId]);
  const finding =
    tile === undefined
      ? undefined
      : checker
          .run({ ...tile, keyId: at.keyId, lang: at.lang })
          .find((found) => !found.ok && found.check === at.check && found.detail === at.detail);
  if (finding === undefined) {
    throw new Refusal(
      409,
      "The saved translation does not have this finding any more. Save the text first, then ignore it.",
    );
  }
  if (finding.level === "error" && !by.mayIgnoreErrors) {
    throw new Refusal(403, "Only an owner or a developer may ignore an error.");
  }
  await db
    .insert(ignoredFinding)
    .values({
      keyId: at.keyId,
      lang: at.lang,
      check: at.check,
      detail: at.detail,
      ignoredBy: by.actorId,
      ignoredAt: by.now,
    })
    .onConflictDoNothing();
}

async function requireKeyOf(db: Db, target: Project, keyId: string): Promise<void> {
  const [key] = await db
    .select({ id: stringKey.id })
    .from(stringKey)
    .where(and(eq(stringKey.id, keyId), eq(stringKey.projectId, target.id)));
  if (key === undefined) throw new Refusal(404, "This key does not exist, or it was deleted.");
}

export async function reportFindingAgain(db: Db, target: Project, at: FindingRef): Promise<void> {
  await requireKeyOf(db, target, at.keyId);
  await db
    .delete(ignoredFinding)
    .where(
      and(
        eq(ignoredFinding.keyId, at.keyId),
        eq(ignoredFinding.lang, at.lang),
        eq(ignoredFinding.check, at.check),
        eq(ignoredFinding.detail, at.detail),
      ),
    );
}

export type IgnoredEntry = FindingRef & {
  namespace: string;
  key: string;
  by: string | null;
  at: Date;
};

export async function listIgnored(db: Db, target: Project): Promise<IgnoredEntry[]> {
  const rows = await db
    .select({
      keyId: ignoredFinding.keyId,
      namespace: stringKey.namespace,
      key: stringKey.name,
      lang: ignoredFinding.lang,
      check: ignoredFinding.check,
      detail: ignoredFinding.detail,
      by: user.name,
      at: ignoredFinding.ignoredAt,
    })
    .from(ignoredFinding)
    .innerJoin(stringKey, eq(stringKey.id, ignoredFinding.keyId))
    .leftJoin(user, eq(user.id, ignoredFinding.ignoredBy))
    .where(
      and(
        eq(stringKey.projectId, target.id),
        isNull(stringKey.deletedAt),
        inJson(ignoredFinding.lang, target.languages),
      ),
    )
    .orderBy(desc(ignoredFinding.ignoredAt), stringKey.name, ignoredFinding.check)
    .limit(IGNORED_LIMIT);
  return rows;
}
