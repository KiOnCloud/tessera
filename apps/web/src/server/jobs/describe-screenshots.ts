import { hasLetters, waysToShow } from "@tessera/core/on-screen";
import { readPicture } from "@tessera/core/picture";
import { syntaxForFormat } from "@tessera/core/qa/index";
import { describeScreenshot } from "../ai/describe-screenshot";
import { isNotAccepted, spendOnAi } from "../ai/spending";
import { Refusal } from "../refusal";
import { findProjectById, type Project, readProjectContext } from "../repo/projects";
import {
  listUndescribed,
  readPictureOf,
  saveDescription,
  type Undescribed,
} from "../repo/screenshots";
import { PLAN_LIMIT } from "../repo/word-count";
import type { JobDeps, JobHandler } from "./run";

const STARTS_FOR_MS = 10_000;
const ENDS_WITHIN_MS = 90_000;
const TRY_AGAIN_MS = 5 * 60_000;
const LIMIT_REACHED = 429;

async function describeOne(
  { db, storage, ai, fetch, clock }: JobDeps,
  target: Project,
  at: Undescribed,
  signal: AbortSignal,
): Promise<string | null> {
  const ways = waysToShow(at.sourceText, syntaxForFormat(target.fileFormat));
  const file = hasLetters(ways) ? await readPictureOf(storage, at) : null;
  const shape = file === null ? null : readPicture(file.bytes);
  if (file === null || shape === null) return "";
  const { about } = await readProjectContext(db, target);
  const { description } = await spendOnAi(
    { db, ai },
    target.workspaceId,
    { tiles: 1, now: clock() },
    () =>
      describeScreenshot(
        { apiKey: ai.apiKey ?? "", baseUrl: ai.baseUrl, model: ai.model, fetch, signal },
        {
          picture: { bytes: file.bytes, type: shape.type },
          ways,
          sourceText: at.sourceText,
          key: at.key,
          note: at.context,
          about,
        },
      ),
  );
  return description;
}

export const describeScreenshots: JobHandler = async ({ projectId = "" }, deps) => {
  const { db, ai, clock } = deps;
  const target = await findProjectById(db, projectId);
  if (target === null || !target.showsScreensToAi || ai.apiKey === undefined) return "done";
  const startedAt = clock().getTime();
  const signal = AbortSignal.timeout(ENDS_WITHIN_MS);
  do {
    const [next] = await listUndescribed(db, target, 1);
    if (next === undefined) return "done";
    try {
      await saveDescription(db, next, await describeOne(deps, target, next, signal));
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      if (error.status === LIMIT_REACHED || error.status === PLAN_LIMIT) return "done";
      if (!isNotAccepted(error)) return { againAt: new Date(clock().getTime() + TRY_AGAIN_MS) };
      await saveDescription(db, next, null);
    }
  } while (clock().getTime() - startedAt < STARTS_FOR_MS);
  return "again";
};
