import {
  type ApiHistory,
  type ApiKeyChange,
  type ApiKeyChanged,
  type ApiKeyEntry,
  type ApiKeyRequest,
  type ApiKeys,
  type ApiSuggestions,
  type ApiTags,
  type ApiTranslationRequest,
  type ApiTranslationSaved,
  CONTEXT_LENGTH,
  KEY_NAME_LENGTH,
  KEYS_PER_PAGE,
  SEARCH_LENGTH,
  TEXT_LENGTH,
} from "@tessera/core/api";
import { TILE_STATUSES, TRANSLATION_STATUSES } from "@tessera/core/status";
import { listed, readCursor, writeCursor } from "./api-query";
import { type Access, requireLanguage } from "./authz";
import {
  fields,
  language,
  languageList,
  namespaceOf,
  oneOf,
  optionalNamespace,
  optionalText,
  optionalWholeNumber,
  plainText,
  tagFilter,
  tagList,
  text,
} from "./input";
import type { Db } from "./platform";
import { Refusal } from "./refusal";
import { completeNewKeys } from "./repo/auto-draft";
import { suggestFromMemory } from "./repo/memory";
import type { Project } from "./repo/projects";
import {
  approveTranslation,
  createKey,
  findKeyByName,
  getHistory,
  getString,
  listStrings,
  requireTargetLanguage,
  type StringRow,
  saveTranslation,
  updateSource,
} from "./repo/strings";
import { listTags, replaceKeyTags } from "./repo/tags";

const SUGGESTIONS = 5;

export type Doer = { actorId: string | null; access: Access; now: Date };
type Given<Body> = Partial<Record<keyof Body, unknown>>;

const asApi = (row: StringRow): ApiKeyEntry => ({
  id: row.id,
  key: row.name,
  namespace: row.namespace,
  sourceText: row.sourceText,
  context: row.context,
  maxLength: row.maxLength,
  tags: row.tags,
  translations: Object.fromEntries(
    Object.entries(row.tiles).map(([lang, { updatedBy: _person, ...tile }]) => [lang, tile]),
  ),
  openThreads: Object.values(row.openThreads).reduce((total, threads) => total + threads, 0),
});

const sizeOf = (value: string | null) =>
  optionalWholeNumber(
    value === null || !/^\d{1,6}$/.test(value) ? (value ?? undefined) : Number(value),
    "field.pageSize",
    { min: 1, max: KEYS_PER_PAGE },
  ) ?? undefined;

async function readNamed(db: Db, target: Project, query: URLSearchParams): Promise<ApiKeys> {
  const at = {
    name: text(query.get("key"), "field.key", KEY_NAME_LENGTH),
    namespace: namespaceOf(query.get("namespace")),
  };
  try {
    const id = await findKeyByName(db, target, at);
    return { keys: [asApi(await getString(db, target, id))], nextCursor: null };
  } catch (error) {
    if (error instanceof Refusal && error.status === 404) return { keys: [], nextCursor: null };
    throw error;
  }
}

export async function readKeys(db: Db, target: Project, query: URLSearchParams): Promise<ApiKeys> {
  if (query.has("key")) return readNamed(db, target, query);
  const status = query.get("status");
  const languages = listed(query.get("languages"));
  const comments = query.get("comments");
  const page = await listStrings(db, target, {
    search: optionalText(query.get("search"), "field.search", SEARCH_LENGTH) ?? undefined,
    status: status === null ? undefined : oneOf(status, TILE_STATUSES, "field.status"),
    languages: languages === undefined ? undefined : languageList(languages, "field.languages"),
    tags: tagFilter(query.get("tags")),
    namespace: optionalNamespace(query.get("namespace")),
    comments: comments === null ? undefined : oneOf(comments, ["open"], "field.comment"),
    limit: sizeOf(query.get("limit")),
    cursor: readCursor(query.get("cursor")),
  });
  return { keys: page.rows.map(asApi), nextCursor: writeCursor(page.nextCursor) };
}

export const readKey = async (db: Db, target: Project, keyId: string): Promise<ApiKeyEntry> =>
  asApi(await getString(db, target, keyId));

const contextOf = (value: unknown) => optionalText(value, "field.context", CONTEXT_LENGTH);
const limitOf = (value: unknown) =>
  optionalWholeNumber(value, "field.maxLength", { min: 1, max: TEXT_LENGTH });

export async function addKey(
  db: Db,
  target: Project,
  body: unknown,
  by: Doer,
): Promise<ApiKeyEntry> {
  const given: Given<ApiKeyRequest> = fields(body);
  const tags = given.tags === undefined ? [] : tagList(given.tags);
  const created = await createKey(
    db,
    target,
    {
      name: text(given.key, "field.keyName", KEY_NAME_LENGTH).trim(),
      namespace: namespaceOf(given.namespace),
      sourceText: text(given.sourceText, "field.sourceText", TEXT_LENGTH),
      context: contextOf(given.context),
      maxLength: limitOf(given.maxLength),
    },
    by.actorId,
    by.now,
  );
  await replaceKeyTags(db, target, created.id, tags);
  await completeNewKeys(db, target, [created.id], by);
  return readKey(db, target, created.id);
}

export async function changeKey(
  db: Db,
  target: Project,
  keyId: string,
  body: unknown,
  by: Doer,
): Promise<ApiKeyChanged> {
  const given: Given<ApiKeyChange> = fields(body);
  const current = await getString(db, target, keyId);
  const tags = given.tags === undefined ? null : tagList(given.tags);
  const { sentBackToReview } = await updateSource(
    db,
    target,
    {
      keyId: current.id,
      sourceText:
        given.sourceText === undefined
          ? current.sourceText
          : text(given.sourceText, "field.sourceText", TEXT_LENGTH),
      context: given.context === undefined ? current.context : contextOf(given.context),
      maxLength: given.maxLength === undefined ? current.maxLength : limitOf(given.maxLength),
    },
    by.actorId,
    by.now,
  );
  if (tags !== null) await replaceKeyTags(db, target, current.id, tags);
  return { key: await readKey(db, target, current.id), sentBackToReview };
}

export async function writeTranslation(
  db: Db,
  target: Project,
  at: { keyId: string; lang: string },
  body: unknown,
  by: Doer,
): Promise<ApiTranslationSaved> {
  const given: Given<ApiTranslationRequest> = fields(body);
  const status = oneOf(given.status, TRANSLATION_STATUSES, "field.status");
  const tile = { keyId: at.keyId, lang: language(at.lang, "field.language") };
  requireLanguage(by.access, tile.lang, status === "approved" ? "review" : "translate");
  const words =
    given.text === undefined ? undefined : plainText(given.text, "field.translation", TEXT_LENGTH);
  const saved =
    status === "approved"
      ? await approveTranslation(
          db,
          target,
          { ...tile, text: words },
          { allowed: true },
          by.actorId,
          by.now,
        )
      : await saveTranslation(
          db,
          target,
          { ...tile, text: text(words, "field.translation", TEXT_LENGTH) },
          by.actorId,
          by.now,
        );
  if (saved === null) throw new Error("a saved translation is missing");
  return { lang: tile.lang, translation: saved };
}

export async function readVersions(
  db: Db,
  target: Project,
  at: { keyId: string; lang: string },
): Promise<ApiHistory> {
  const lang = language(at.lang, "field.language");
  requireTargetLanguage(target, lang);
  const versions = await getHistory(db, target, { keyId: at.keyId, lang });
  return {
    entries: versions.map((version) => ({
      text: version.text,
      status: version.status,
      origin: version.origin,
      createdAt: version.at.toISOString(),
    })),
  };
}

export async function readSuggestions(
  db: Db,
  target: Project,
  at: { keyId: string; lang: string },
): Promise<ApiSuggestions> {
  const lang = language(at.lang, "field.language");
  requireTargetLanguage(target, lang);
  const row = await getString(db, target, at.keyId);
  const place = { keyId: row.id, lang, text: row.sourceText };
  return { suggestions: await suggestFromMemory(db, target, place, SUGGESTIONS) };
}

export const readTagsInUse = async (db: Db, target: Project): Promise<ApiTags> => ({
  tags: await listTags(db, target),
});
