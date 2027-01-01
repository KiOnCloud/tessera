import { levelsFor, syntaxForFormat } from "@tessera/core/qa/index";
import { tileStatus } from "@tessera/core/status";
import { type Message, type Translate, textIn, type Untranslated } from "~/i18n/text";
import type { Db } from "../platform";
import type { AiSettings } from "../platform/settings";
import { Refusal } from "../refusal";
import { noteRejectedDraft } from "../repo/auto-draft";
import { readChecker } from "../repo/checks";
import { listGlossary } from "../repo/glossary";
import { memoryKey, recall, suggestFromMemory } from "../repo/memory";
import { readStoredTile, recordDraft } from "../repo/operations";
import { type Project, readProjectContext } from "../repo/projects";
import { describedScreens } from "../repo/screenshots";
import {
  addMissingTranslation,
  getString,
  listApprovedSamples,
  listNearbyStrings,
  readPreviousVersion,
  requireTargetLanguage,
  type StringRow,
  saveTranslation,
  type Tile,
} from "../repo/strings";
import { hashSource } from "../source-hash";
import { draftTranslation } from "./draft";
import { spendOnAi } from "./spending";

const SAMPLES = 3;
const NEARBY_STRINGS = 8;
const SCREENS = 2;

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

export type Drafting = {
  db: Db;
  ai: AiSettings;
  fetch?: typeof fetch | undefined;
  signal?: AbortSignal | undefined;
  t?: Translate;
};

type Proposal =
  | { ok: true; text: string; origin: "ai" | "memory" }
  | { ok: false; reason: Message | Untranslated };

async function propose(
  { db, ai, fetch, signal }: Drafting,
  target: Project,
  row: StringRow,
  lang: string,
  now: Date,
): Promise<Proposal> {
  if (ai.apiKey === undefined) {
    throw new Refusal(503, "ai.notSetUp");
  }
  const at = { keyId: row.id, lang };
  const remembered = await rememberedText(db, target, {
    ...at,
    source: row.sourceText,
    maxLength: row.maxLength,
    current: row.tiles[lang] ?? null,
  });
  if (remembered !== null) return { ok: true, text: remembered, origin: "memory" };

  const [glossary, similar, context, nearby, previous, screens] = await Promise.all([
    listGlossary(db, target),
    suggestFromMemory(db, target, { ...at, text: row.sourceText }, SAMPLES),
    readProjectContext(db, target),
    listNearbyStrings(
      db,
      target,
      { namespace: row.namespace, name: row.name, lang },
      NEARBY_STRINGS,
    ),
    readPreviousVersion(db, at),
    target.showsScreensToAi ? describedScreens(db, row.id, SCREENS) : [],
  ]);
  const samples =
    similar.length > 0
      ? similar.map(({ source, text }) => ({ source, translation: text }))
      : await listApprovedSamples(db, target, at, SAMPLES);

  const outcome = await spendOnAi({ db, ai }, target.workspaceId, { tiles: 1, now }, () =>
    draftTranslation(
      { apiKey: ai.apiKey ?? "", baseUrl: ai.baseUrl, model: ai.model, fetch, signal },
      {
        sourceLang: target.sourceLang,
        targetLang: lang,
        source: row.sourceText,
        context: row.context,
        maxLength: row.maxLength,
        syntax: syntaxForFormat(target.fileFormat),
        glossary,
        samples,
        about: context.about,
        languageNote: context.notes[lang] ?? null,
        nearby,
        previous,
        screens,
        levels: levelsFor(target.checks, target.languageChecks[lang]),
      },
    ),
  );
  return outcome.ok
    ? { ok: true, text: outcome.text, origin: "ai" }
    : { ok: false, reason: outcome.reason };
}

export async function draftCell(
  drafting: Drafting,
  target: Project,
  at: { keyId: string; lang: string },
  actor: { id: string; name: string },
  now: Date,
  operationId?: string,
): Promise<DraftedTile> {
  const { db, ai, t = textIn("en") } = drafting;
  if (ai.apiKey === undefined) {
    throw new Refusal(503, "ai.notSetUp");
  }
  requireTargetLanguage(target, at.lang);
  const row = await getString(db, target, at.keyId);
  if (tileStatus(row.tiles[at.lang] ?? null) === "approved") {
    throw new Refusal(409, "ai.approvedTile");
  }
  const proposal = await propose(drafting, target, row, at.lang, now);
  if (!proposal.ok) {
    return { outcome: "rejected", reason: t("ai.notSaved", { reason: proposal.reason }) };
  }
  const { text, origin } = proposal;
  const before = operationId === undefined ? null : await readStoredTile(db, at);
  const saved = await saveTranslation(db, target, { ...at, text, origin }, actor.id, now);
  if (saved === null) return { outcome: "rejected", reason: t("ai.emptyDraft") };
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
  return { outcome: "saved", tile: withName(saved, actor) };
}

export async function draftMissingTile(
  drafting: Drafting,
  target: Project,
  { keyId, lang }: { keyId: string; lang: string },
  now: Date,
): Promise<"saved" | "rejected" | "overtaken"> {
  const { db } = drafting;
  const row = await getString(db, target, keyId);
  const sourceHash = await hashSource(row.sourceText);
  const proposal = await propose(drafting, target, row, lang, now);
  if (!proposal.ok) {
    await noteRejectedDraft(db, { keyId, lang, sourceHash }, now);
    return "rejected";
  }
  const { text, origin } = proposal;
  const isSaved = await addMissingTranslation(
    db,
    target,
    { keyId, lang, text, origin, sourceHash },
    now,
  );
  return isSaved ? "saved" : "overtaken";
}
