import { readTagFilter } from "@tessera/core/tags";
import { and, eq, isNull } from "drizzle-orm";
import type { Membership } from "../authz";
import { project, publication, stringKey } from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import { type GlossaryEntry, listGlossary } from "./glossary";
import { findMembership } from "./members";
import { type OpenProject, openProject, type Project } from "./projects";
import { goesOutByItself } from "./publications";
import { tagConditions } from "./string-filter";
import { getString, listNamedStrings, type StringRow } from "./strings";
import { isListedWebsite } from "./websites";

export const MOST_PRESSED = 20;
const ADDRESS = /\/live\/([A-Za-z0-9_-]{22})\/*$/;

export type AddressedPublication = typeof publication.$inferSelect;
export type Addressed = OpenProject & {
  membership: Membership;
  publication: AddressedPublication;
};
export type PressedName = { namespace: string; name: string };
export type Pressed = { strings: StringRow[]; terms: GlossaryEntry[] };

export async function openAtAddress(db: Db, userId: string, address: string): Promise<Addressed> {
  const nobody = () => new Refusal(404, "refusal.noProjectAtAddress");
  const id = ADDRESS.exec(address)?.[1];
  if (id === undefined) throw nobody();
  const [found] = await db
    .select({ publication, slug: project.slug, workspaceId: project.workspaceId })
    .from(publication)
    .innerJoin(project, eq(project.id, publication.projectId))
    .where(and(eq(publication.address, id), isNull(project.deletedAt)));
  if (found === undefined) throw nobody();
  const membership = await findMembership(db, userId, found.workspaceId);
  if (membership === null) throw nobody();
  const opened = await openProject(db, membership, found.slug).catch((error: unknown) => {
    throw error instanceof Refusal && error.status === 404 ? nobody() : error;
  });
  return { ...opened, membership, publication: found.publication };
}

async function isInPublication(
  db: Db,
  { namespaces, tags }: AddressedPublication,
  { id, namespace }: StringRow,
): Promise<boolean> {
  if (!(namespaces?.includes(namespace) ?? true)) return false;
  const filter = tags === null ? null : readTagFilter(tags);
  if (filter === null) return true;
  const found = await db
    .select({ id: stringKey.id })
    .from(stringKey)
    .where(and(eq(stringKey.id, id), ...tagConditions(filter)));
  return found.length > 0;
}

export async function readPressed(
  db: Db,
  target: Project,
  names: readonly PressedName[],
): Promise<Pressed> {
  const [strings, terms] = await Promise.all([
    listNamedStrings(db, target, names),
    listGlossary(db, target),
  ]);
  return { strings, terms };
}

export async function requireWebsite(db: Db, target: Project, website: string): Promise<void> {
  if (!(await isListedWebsite(db, target, website))) {
    throw new Refusal(403, "refusal.websiteNotListed", { website });
  }
}

export async function isShownAfter(
  db: Db,
  target: Project,
  from: AddressedPublication,
  { keyId, lang }: { keyId: string; lang: string },
): Promise<boolean> {
  if (!goesOutByItself(from) || !(from.languages?.includes(lang) ?? true)) return false;
  const row = await getString(db, target, keyId);
  const isRead = lang === target.sourceLang || row.tiles[lang]?.status === "approved";
  if (!isRead && from.onlyApproved) return false;
  return isInPublication(db, from, row);
}
