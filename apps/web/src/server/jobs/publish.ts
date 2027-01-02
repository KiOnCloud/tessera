import { findProjectById } from "../repo/projects";
import {
  publishByItself,
  queueOverdue,
  removePublishedFiles,
  SETTLE_MS,
  sweepPublications,
} from "../repo/publications";
import type { JobHandler } from "./run";

const TRY_BUSY_AGAIN_MS = 5000;

export const publish: JobHandler = async (
  { projectId = "", publicationId = "" },
  { db, storage, clock },
) => {
  const target = await findProjectById(db, projectId);
  if (target === null) return "done";
  const outcome = await publishByItself({ db, storage }, target, publicationId, clock());
  if (outcome === "done") return "done";
  const wait = outcome === "busy" ? TRY_BUSY_AGAIN_MS : SETTLE_MS;
  return { againAt: new Date(clock().getTime() + wait) };
};

export const publishOverdue: JobHandler = async (_, { db, clock }) => {
  await queueOverdue(db, clock());
  return "done";
};

export const forgetPublication: JobHandler = async (
  { projectId = "", publicationId = "" },
  { storage },
) => {
  await removePublishedFiles(storage, { projectId, id: publicationId });
  return "done";
};

export const sweepOldVersions: JobHandler = async (_, { db, storage, clock }) => {
  let after: string | null = "";
  while (after !== null) after = await sweepPublications({ db, storage }, clock(), after);
  return "done";
};
