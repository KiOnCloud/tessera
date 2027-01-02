import { syncEverything } from "../billing/sync";
import {
  applyLimits,
  countNextKeys,
  ensurePlansEverywhere,
  forgetEvents,
  noteLook,
  recountEverything,
  recountSince,
} from "../repo/plan";
import type { JobHandler } from "./run";

const DAY_MS = 24 * 60 * 60_000;
const COUNTS_FOR_MS = 10_000;
const MISSED_LOOKS_MS = 3 * 60 * 60_000;

export const countWordsInTurn: JobHandler = async (_, { db, billing, clock }) => {
  if (!billing) return "done";
  const startedAt = clock().getTime();
  do {
    if ((await countNextKeys(db, clock())) === "done") return "done";
  } while (clock().getTime() - startedAt < COUNTS_FOR_MS);
  return "again";
};

export const lookAfterPlans: JobHandler = async (_, { db, billing, clock }) => {
  if (!billing) return "done";
  const now = clock();
  await ensurePlansEverywhere(db);
  await applyLimits(db);
  const lastLook = await noteLook(db, now);
  const wasAway = lastLook === null || now.getTime() - lastLook.getTime() > MISSED_LOOKS_MS;
  if (wasAway) await recountEverything(db);
  else await recountSince(db, new Date(now.getTime() - DAY_MS));
  await forgetEvents(db, now);
  await syncEverything(billing, clock);
  return "done";
};
