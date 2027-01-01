import { draftMissingTile } from "../ai/draft-cell";
import { Refusal } from "../refusal";
import { findProjectById } from "../repo/projects";
import { noteChange } from "../repo/publications";
import { listMissingTiles } from "../repo/strings";
import { PLAN_LIMIT } from "../repo/word-count";
import type { JobHandler } from "./run";

const STARTS_FOR_MS = 10_000;
const ENDS_WITHIN_MS = 90_000;
const TILES_AT_ONCE = 3;
const TRY_AGAIN_MS = 5 * 60_000;
const LIMIT_REACHED = 429;
const UNAVAILABLE = 503;

const statusOf = (result: PromiseSettledResult<unknown>): number | null => {
  if (result.status === "fulfilled") return null;
  if (result.reason instanceof Refusal) return result.reason.status;
  throw result.reason;
};

export const draftMissing: JobHandler = async ({ projectId = "" }, { db, ai, fetch, clock }) => {
  const target = await findProjectById(db, projectId);
  if (target === null || !target.autoDraft || ai.apiKey === undefined) return "done";
  const startedAt = clock().getTime();
  const signal = AbortSignal.timeout(ENDS_WITHIN_MS);
  do {
    const tiles = await listMissingTiles(db, target, target.languages, TILES_AT_ONCE, {
      leaveRejected: true,
    });
    if (tiles.length === 0) return "done";
    const results = await Promise.allSettled(
      tiles.map((tile) => draftMissingTile({ db, ai, fetch, signal }, target, tile, clock())),
    );
    if (results.some(({ status }) => status === "fulfilled")) await noteChange(db, target, clock());
    const refused = results.map(statusOf);
    if (refused.includes(LIMIT_REACHED) || refused.includes(PLAN_LIMIT)) return "done";
    if (refused.includes(UNAVAILABLE))
      return { againAt: new Date(clock().getTime() + TRY_AGAIN_MS) };
  } while (clock().getTime() - startedAt < STARTS_FOR_MS);
  return "again";
};
