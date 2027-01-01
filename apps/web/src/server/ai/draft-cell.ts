import { levelsFor, syntaxForFormat } from "@tessera/core/qa/index";
import { tileStatus } from "@tessera/core/status";
import { type Translate, textIn } from "~/i18n/text";
import type { Db } from "../platform";
import type { AiSettings } from "../platform/settings";
import { Refusal } from "../refusal";
import { recordTokens, releaseTile, reserveTile } from "../repo/ai-usage";
import { readChecker } from "../repo/checks";
import { listGlossary } from "../repo/glossary";
import { memoryKey, recall, suggestFromMemory } from "../repo/memory";
import { readStoredTile, recordDraft } from "../repo/operations";
import { type Project, readProjectContext } from "../repo/projects";
import {
  getString,
  listApprovedSamples,
  listNearbyStrings,
  readPreviousVersion,
  requireTargetLanguage,
  saveTranslation,
  type Tile,
} from "../repo/strings";
import { hashSource } from "../source-hash";
import { ClaudeFailure, draftTranslation } from "./draft";
import { usageMonth } from "./usage";

const SAMPLES = 3;
const NEARBY_STRINGS = 8;

const withName = (tile: Omit<Tile, "updatedBy">, actor: { name: string }): Tile => ({
  text: tile.text,
  status: tile.status,
  origin: tile.origin,
  stale: tile.stale,
  updatedBy: actor.name,
});

async function rememberedText(
  db: Db,
  target: Project,
  at: {
    keyId: string;
    lang: string;
    source: string;
    maxLength: number | null;
    current: Tile | null;
  },
): Promise<string | null> {
  if (!target.memoryFill || !(at.current === null || at.current.stale)) return null;
  const hash = await hashSource(at.source);
  const memory = await recall(db, target, { hashes: [hash], languages: [at.lang] });
  const text = memory.get(memoryKey(hash, at.lang))?.text ?? null;
  if (text === null) return null;
  const checker = await readChecker(db, target, [at.keyId]);
  return checker.errors({ ...at, text }).length > 0 ? null : text;
}

export type DraftedTile =
  { outcome: "saved"; tile: Tile } | { outcome: "rejected"; reason: string };

export type Drafting = { db: Db; ai: AiSettings; fetch?: typeof fetch; t?: Translate };

export async function draftCell(
  { db, ai, fetch, t = textIn("en") }: Drafting,
  target: Project,
  at: { keyId: string; lang: string },
  actor: { id: string; name: string },
  now: Date,
  operationId?: string,
): Promise<DraftedTile> {
  if (ai.apiKey === undefined) {
    throw new Refusal(503, "ai.notSetUp");
  }
  requireTargetLanguage(target, at.lang);
  const row = await getString(db, target, at.keyId);
  if (tileStatus(row.tiles[at.lang] ?? null) === "approved") {
    throw new Refusal(409, "ai.approvedTile");
  }

  const save = async (text: string, origin: "ai" | "memory"): Promise<Tile | null> => {
    const before = operationId === undefined ? null : await readStoredTile(db, at);
    const saved = await saveTranslation(db, target, { ...at, text, origin }, actor.id, now);
    if (saved === null) return null;
    const after = operationId === undefined ? null : await readStoredTile(db, at);
    if (operationId !== undefined && after !== null) {
      await recordDraft(
        db,
        target,
        at,
        { before, after },
        { id: operationId, actorId: actor.id, now },
      );
    }
    return withName(saved, actor);
  };

  const remembered = await rememberedText(db, target, {
    keyId: at.keyId,
    lang: at.lang,
    source: row.sourceText,
    maxLength: row.maxLength,
    current: row.tiles[at.lang] ?? null,
  });
  if (remembered !== null) {
    const tile = await save(remembered, "memory");
    if (tile !== null) return { outcome: "saved", tile };
  }

  const [glossary, similar, context, nearby, previous] = await Promise.all([
    listGlossary(db, target),
    suggestFromMemory(db, target, { ...at, text: row.sourceText }, SAMPLES),
    readProjectContext(db, target),
    listNearbyStrings(
      db,
      target,
      { namespace: row.namespace, name: row.name, lang: at.lang },
      NEARBY_STRINGS,
    ),
    readPreviousVersion(db, at),
  ]);
  const samples =
    similar.length > 0
      ? similar.map(({ source, text }) => ({ source, translation: text }))
      : await listApprovedSamples(db, target, at, SAMPLES);

  const month = usageMonth(now);
  if (!(await reserveTile(db, target.workspaceId, month, ai.monthlyTileLimit))) {
    throw new Refusal(429, "ai.monthlyLimit", { limit: ai.monthlyTileLimit ?? 0 });
  }
  let outcome: Awaited<ReturnType<typeof draftTranslation>>;
  try {
    outcome = await draftTranslation(
      { apiKey: ai.apiKey, baseUrl: ai.baseUrl, model: ai.model, fetch },
      {
        sourceLang: target.sourceLang,
        targetLang: at.lang,
        source: row.sourceText,
        context: row.context,
        maxLength: row.maxLength,
        syntax: syntaxForFormat(target.fileFormat),
        glossary,
        samples,
        about: context.about,
        languageNote: context.notes[at.lang] ?? null,
        nearby,
        previous,
        levels: levelsFor(target.checks, target.languageChecks[at.lang]),
      },
    );
  } catch (error) {
    await releaseTile(db, target.workspaceId, month);
    if (!(error instanceof ClaudeFailure)) throw error;
    await recordTokens(db, target.workspaceId, month, error.usage);
    console.error("claude request failed", error.kind);
    throw new Refusal(503, error.shown.key, error.shown.values);
  }

  await recordTokens(db, target.workspaceId, month, outcome.usage);
  if (!outcome.ok) {
    return { outcome: "rejected", reason: t("ai.notSaved", { reason: outcome.reason }) };
  }
  const tile = await save(outcome.text, "ai");
  return tile === null
    ? { outcome: "rejected", reason: t("ai.emptyDraft") }
    : { outcome: "saved", tile };
}
