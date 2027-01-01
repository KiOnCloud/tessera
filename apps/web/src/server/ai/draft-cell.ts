import { syntaxForFormat } from "@tessera/core/qa/index";
import { tileStatus } from "@tessera/core/status";
import type { Db } from "../platform";
import type { AiSettings } from "../platform/settings";
import { Refusal } from "../refusal";
import { recordTokens, releaseTile, reserveTile } from "../repo/ai-usage";
import { listGlossary } from "../repo/glossary";
import { readStoredTile, recordDraft } from "../repo/operations";
import type { Project } from "../repo/projects";
import {
  getString,
  listApprovedSamples,
  requireTargetLanguage,
  saveTranslation,
  type Tile,
} from "../repo/strings";
import { ClaudeFailure, draftTranslation } from "./draft";
import { limitMessage, usageMonth } from "./usage";

const TONE_SAMPLES = 3;

export type DraftedTile =
  { outcome: "saved"; tile: Tile } | { outcome: "rejected"; reason: string };

export type Drafting = { db: Db; ai: AiSettings; fetch?: typeof fetch };

export async function draftCell(
  { db, ai, fetch }: Drafting,
  target: Project,
  at: { keyId: string; lang: string },
  actor: { id: string; name: string },
  now: Date,
  operationId?: string,
): Promise<DraftedTile> {
  if (ai.apiKey === undefined) {
    throw new Refusal(503, "AI drafting is not set up on this server.");
  }
  requireTargetLanguage(target, at.lang);
  const row = await getString(db, target, at.keyId);
  if (tileStatus(row.tiles[at.lang] ?? null) === "approved") {
    throw new Refusal(409, "This translation is approved. Edit it by hand to change it.");
  }

  const [glossary, samples] = await Promise.all([
    listGlossary(db, target),
    listApprovedSamples(db, target, at, TONE_SAMPLES),
  ]);

  const month = usageMonth(now);
  if (!(await reserveTile(db, target.workspaceId, month, ai.monthlyTileLimit))) {
    throw new Refusal(429, limitMessage(ai.monthlyTileLimit ?? 0));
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
      },
    );
  } catch (error) {
    await releaseTile(db, target.workspaceId, month);
    if (!(error instanceof ClaudeFailure)) throw error;
    await recordTokens(db, target.workspaceId, month, error.usage);
    console.error("claude request failed", error.kind);
    throw new Refusal(503, error.message);
  }

  await recordTokens(db, target.workspaceId, month, outcome.usage);
  if (!outcome.ok) {
    return { outcome: "rejected", reason: `The AI draft was not saved. ${outcome.reason}` };
  }
  const before = operationId === undefined ? null : await readStoredTile(db, at);
  const saved = await saveTranslation(
    db,
    target,
    { ...at, text: outcome.text, origin: "ai" },
    actor.id,
    now,
  );
  if (saved === null) {
    return { outcome: "rejected", reason: "The AI draft was not saved. It was empty." };
  }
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
  return { outcome: "saved", tile: { ...saved, updatedBy: actor.name } };
}
