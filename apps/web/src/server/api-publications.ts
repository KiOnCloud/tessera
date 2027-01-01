import type { ApiPublication, ApiPublications, ApiVersions } from "@tessera/core/api";
import type { Doer } from "./api-keys";
import { wholeNumber } from "./input";
import type { Db } from "./platform";
import type { FileStorage } from "./platform/storage";
import type { Project } from "./repo/projects";
import {
  goBackTo,
  listPublications,
  listVersions,
  publishNow,
  readPublication,
} from "./repo/publications";

type At = { db: Db; storage: FileStorage; origin: string };

export const readPublications = async (
  { db, origin }: At,
  target: Project,
): Promise<ApiPublications> => ({ publications: await listPublications(db, target, origin) });

export async function publishTexts(
  at: At,
  target: Project,
  id: string,
  by: Doer,
): Promise<ApiPublication> {
  await publishNow(at, target, id, by);
  return readPublication(at.db, target, id, at.origin);
}

export async function readKeptVersions(
  { db }: Pick<At, "db">,
  target: Project,
  id: string,
): Promise<ApiVersions> {
  const versions = await listVersions(db, target, id);
  return { versions: versions.map(({ actor: _actor, ...version }) => version) };
}

export async function bringVersionBack(
  at: At,
  target: Project,
  asked: { id: string; version: unknown },
  by: Doer,
): Promise<ApiPublication> {
  await goBackTo(at.db, target, asked.id, wholeNumber(asked.version, "field.version"), by);
  return readPublication(at.db, target, asked.id, at.origin);
}
