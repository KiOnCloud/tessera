import { KEYS_PER_PAGE, SEARCH_LENGTH } from "./api";
import * as schemas from "./api-schemas";
import { type AnySchema, oneOf, text, whole } from "./json-schema";
import { PICTURE_NAME_LENGTH, PICTURE_TYPES } from "./picture";
import { TILE_STATUSES } from "./status";

export type ApiMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export type ApiScope = "read" | "write" | "translate";

export type ApiParameter = {
  name: string;
  description: string;
  schema: AnySchema;
  required?: boolean;
};

export type ApiAnswer =
  | { status: 200 | 201; schema: AnySchema; description: string }
  | { status: 200; file: string; description: string }
  | { status: 204; description: string };

export type ApiEndpoint = {
  id: string;
  method: ApiMethod;
  path: string;
  outsideProject?: true;
  group: string;
  scopes: readonly ApiScope[];
  summary: string;
  note?: string;
  query?: readonly ApiParameter[];
  body?: AnySchema;
  bodyFile?: readonly string[];
  answer: ApiAnswer;
};

const API_ROOT = "/api/v1";
export const API_BASE = `${API_ROOT}/projects/{project}`;

export const pathOf = ({ path, outsideProject }: ApiEndpoint): string =>
  `${outsideProject === true ? API_ROOT : API_BASE}${path}`;

export const PATH_PARAMETERS: Readonly<Record<string, string>> = {
  project: "The project's address name or its id",
  key: "The id of a key",
  lang: "A target language of the project, such as vi",
  term: "The id of a glossary term",
  thread: "The id of a thread",
  screenshot: "The id of a screenshot",
  publication: "The id of a publication",
  version: "The number of a version",
  operation: "The id of a change, as an earlier answer or the list gives it",
};

const read = ["read"] as const;
const write = ["write"] as const;
const translate = ["write", "translate"] as const;

const ok = (schema: AnySchema, description: string): ApiAnswer => ({
  status: 200,
  schema,
  description,
});
const created = (schema: AnySchema, description: string): ApiAnswer => ({
  status: 201,
  schema,
  description,
});
const gone: ApiAnswer = { status: 204, description: "Done, with an empty answer" };

const cursor: ApiParameter = {
  name: "cursor",
  description: "nextCursor of the previous page",
  schema: text(),
};
const namespace: ApiParameter = {
  name: "namespace",
  description: "The translation file, default when left out",
  schema: text(),
};
const approvedOnly: ApiParameter = {
  name: "approvedOnly",
  description: "1 leaves out translations that wait for review",
  schema: oneOf(["0", "1"]),
};
const langAsked: ApiParameter = {
  name: "lang",
  description: "The language, the source language included",
  schema: text(),
  required: true,
};

const FILES = "Files";
const KEYS = "Keys and translations";
const SCREENS = "Screenshots";
const PUBLISHING = "Publishing";
const MANY = "Many strings at once";
const QUALITY = "Checks, glossary and memory";
const COMMENTS = "Comments";
const PERSONAL = "Projects and inbox";

export const API_ENDPOINTS: readonly ApiEndpoint[] = [
  {
    id: "readStatus",
    method: "GET",
    path: "/status",
    group: FILES,
    scopes: read,
    summary: "The project and how much of each language is done",
    answer: ok(schemas.projectStatus, "The project and its coverage"),
  },
  {
    id: "importFile",
    method: "POST",
    path: "/import",
    group: FILES,
    scopes: translate,
    summary: "Import a source or translation file",
    note: "A key that may only translate can import kind translation, nothing else.",
    query: [
      {
        name: "dryRun",
        description: "1 says what would change and changes nothing",
        schema: oneOf(["0", "1"]),
      },
    ],
    body: schemas.importRequest,
    answer: ok(schemas.importAnswer, "What changed, or what would change"),
  },
  {
    id: "exportFile",
    method: "GET",
    path: "/export",
    group: FILES,
    scopes: read,
    summary: "Export one language as a file",
    query: [
      langAsked,
      approvedOnly,
      namespace,
      {
        name: "missing",
        description: "What to do with missing translations",
        schema: oneOf(["omit", "empty"]),
      },
      { name: "format", description: "Another format than the project's", schema: text() },
    ],
    answer: {
      status: 200,
      file: "application/octet-stream",
      description: "The file. The header x-tessera-losses says what the format could not hold",
    },
  },
  {
    id: "readEntries",
    method: "GET",
    path: "/entries",
    group: FILES,
    scopes: read,
    summary: "The names and texts of one language, as an export would write them",
    query: [langAsked, approvedOnly, namespace],
    answer: ok(schemas.entries, "The texts in the order of the file"),
  },
  {
    id: "listKeys",
    method: "GET",
    path: "/keys",
    group: KEYS,
    scopes: read,
    summary: "List keys with their translations, ordered by name",
    query: [
      { name: "key", description: "Only the key with exactly this name", schema: text() },
      {
        name: "search",
        description: "Part of a name, a source text or a translation",
        schema: text({ maxLength: SEARCH_LENGTH }),
      },
      {
        name: "status",
        description: "Keys with such a translation in one of the languages",
        schema: oneOf(TILE_STATUSES),
      },
      {
        name: "languages",
        description: "Languages to look at, separated by commas. All when left out",
        schema: text(),
      },
      {
        name: "tags",
        description: "As typed in the tag filter: ios, release-*, !draft",
        schema: text(),
      },
      { ...namespace, description: "Only keys of this translation file" },
      {
        name: "comments",
        description: "Keys with a thread that is not closed",
        schema: oneOf(["open"]),
      },
      {
        name: "limit",
        description: "Keys on a page",
        schema: whole({ minimum: 1, maximum: KEYS_PER_PAGE }),
      },
      cursor,
    ],
    answer: ok(schemas.keys, "One page of keys"),
  },
  {
    id: "createKey",
    method: "POST",
    path: "/keys",
    group: KEYS,
    scopes: write,
    summary: "Add a key",
    body: schemas.keyRequest,
    answer: created(schemas.keyEntry, "The new key, filled from memory where the project says so"),
  },
  {
    id: "readKey",
    method: "GET",
    path: "/keys/{key}",
    group: KEYS,
    scopes: read,
    summary: "Read one key",
    answer: ok(schemas.keyEntry, "The key with its translations"),
  },
  {
    id: "updateKey",
    method: "PATCH",
    path: "/keys/{key}",
    group: KEYS,
    scopes: write,
    summary: "Change the source text, context, length limit or tags of a key",
    note: "What is left out stays. A new source text sends approved translations back to review.",
    body: schemas.keyChange,
    answer: ok(schemas.keyChanged, "The key as it is now"),
  },
  {
    id: "deleteKey",
    method: "DELETE",
    path: "/keys/{key}",
    group: KEYS,
    scopes: write,
    summary: "Move a key to the trash",
    answer: gone,
  },
  {
    id: "saveTranslation",
    method: "PUT",
    path: "/keys/{key}/translations/{lang}",
    group: KEYS,
    scopes: translate,
    summary: "Write a translation, approve it, or both",
    note: "Approving a text with an error is refused with 422.",
    body: schemas.translationRequest,
    answer: ok(schemas.translationSaved, "The translation as it is now"),
  },
  {
    id: "readHistory",
    method: "GET",
    path: "/keys/{key}/translations/{lang}/history",
    group: KEYS,
    scopes: read,
    summary: "Earlier versions of a translation, newest first",
    answer: ok(schemas.history, "The versions"),
  },
  {
    id: "readSuggestions",
    method: "GET",
    path: "/keys/{key}/translations/{lang}/suggestions",
    group: KEYS,
    scopes: read,
    summary: "What translation memory holds for texts like this one",
    answer: ok(schemas.suggestions, "The closest first"),
  },
  {
    id: "changeMany",
    method: "POST",
    path: "/bulk",
    group: MANY,
    scopes: translate,
    summary: "Change many keys or translations at once",
    note: "One request looks at up to 500 keys. Send nextCursor and operation again until nextCursor is null. A key that may only translate cannot tag, move or delete.",
    body: schemas.bulkRequest,
    answer: ok(schemas.bulk, "What changed and what was left alone, by reason"),
  },
  {
    id: "listOperations",
    method: "GET",
    path: "/operations",
    group: MANY,
    scopes: read,
    summary: "Changes to many strings in the last 24 hours",
    answer: ok(schemas.operations, "Newest first"),
  },
  {
    id: "undoOperation",
    method: "POST",
    path: "/operations/{operation}/undo",
    group: MANY,
    scopes: write,
    summary: "Take a change to many strings back",
    answer: ok(schemas.undone, "What came back and what someone had changed since"),
  },
  {
    id: "listTrash",
    method: "GET",
    path: "/trash",
    group: MANY,
    scopes: read,
    summary: "Deleted keys, up to 100, newest first",
    answer: ok(schemas.trash, "The trash"),
  },
  {
    id: "restoreKeys",
    method: "POST",
    path: "/trash/restore",
    group: MANY,
    scopes: write,
    summary: "Bring deleted keys back",
    body: schemas.keyIds,
    answer: ok(schemas.restored, "How many came back"),
  },
  {
    id: "purgeKeys",
    method: "POST",
    path: "/trash/purge",
    group: MANY,
    scopes: write,
    summary: "Delete keys in the trash for good",
    note: "This cannot be undone.",
    body: schemas.keyIds,
    answer: ok(schemas.purged, "How many are gone"),
  },
  {
    id: "listTags",
    method: "GET",
    path: "/tags",
    group: MANY,
    scopes: read,
    summary: "The tags in use",
    answer: ok(schemas.tags, "Each tag and how many keys have it"),
  },
  {
    id: "listFindings",
    method: "GET",
    path: "/checks",
    group: QUALITY,
    scopes: read,
    summary: "What the checks find in the translations",
    query: [
      { name: "lang", description: "One language. All when left out", schema: text() },
      cursor,
    ],
    answer: ok(schemas.checks, "One page of findings"),
  },
  {
    id: "ignoreFinding",
    method: "POST",
    path: "/checks/ignored",
    group: QUALITY,
    scopes: write,
    summary: "Ignore a finding, or report it again",
    body: schemas.findingChange,
    answer: ok(schemas.findingChanged, "Whether the finding is ignored now"),
  },
  {
    id: "proofread",
    method: "POST",
    path: "/checks/proofread",
    group: QUALITY,
    scopes: write,
    summary: "Let AI read translations for spelling and grammar, one part at a time",
    body: schemas.proofreadRequest,
    answer: ok(schemas.proofread, "What was read, and how many texts are left"),
  },
  {
    id: "listTerms",
    method: "GET",
    path: "/glossary",
    group: QUALITY,
    scopes: read,
    summary: "The glossary",
    answer: ok(schemas.glossary, "Every term"),
  },
  {
    id: "createTerm",
    method: "POST",
    path: "/glossary",
    group: QUALITY,
    scopes: write,
    summary: "Add a term",
    body: schemas.termRequest,
    answer: created(schemas.term, "The new term"),
  },
  {
    id: "updateTerm",
    method: "PUT",
    path: "/glossary/{term}",
    group: QUALITY,
    scopes: write,
    summary: "Replace a term",
    body: schemas.termRequest,
    answer: ok(schemas.term, "The term as it is now"),
  },
  {
    id: "deleteTerm",
    method: "DELETE",
    path: "/glossary/{term}",
    group: QUALITY,
    scopes: write,
    summary: "Remove a term",
    answer: gone,
  },
  {
    id: "listScreenshots",
    method: "GET",
    path: "/keys/{key}/screenshots",
    group: SCREENS,
    scopes: read,
    summary: "Screenshots of a key, newest first",
    answer: ok(schemas.screenshots, "Its screenshots"),
  },
  {
    id: "addScreenshot",
    method: "POST",
    path: "/keys/{key}/screenshots",
    group: SCREENS,
    scopes: write,
    summary: "Add a screenshot to a key",
    note: "The body is the picture itself: PNG, JPEG, WebP or GIF, at most 5 MB. A key has at most 10.",
    query: [
      {
        name: "filename",
        description: "What the picture is called",
        schema: text({ maxLength: PICTURE_NAME_LENGTH }),
      },
    ],
    bodyFile: PICTURE_TYPES,
    answer: created(schemas.screenshot, "The new screenshot"),
  },
  {
    id: "readScreenshot",
    method: "GET",
    path: "/screenshots/{screenshot}",
    group: SCREENS,
    scopes: read,
    summary: "The picture of a screenshot",
    answer: { status: 200, file: "image/*", description: "The picture" },
  },
  {
    id: "deleteScreenshot",
    method: "DELETE",
    path: "/screenshots/{screenshot}",
    group: SCREENS,
    scopes: write,
    summary: "Delete a screenshot for good",
    answer: gone,
  },
  {
    id: "listPublications",
    method: "GET",
    path: "/publications",
    group: PUBLISHING,
    scopes: read,
    summary: "The public addresses of the project, with their files",
    answer: ok(schemas.publications, "The publications, the oldest first"),
  },
  {
    id: "publish",
    method: "POST",
    path: "/publications/{publication}/publish",
    group: PUBLISHING,
    scopes: write,
    summary: "Publish the texts as they are now",
    note: "Also ends the stay of an earlier version. Nothing new is made when no text changed.",
    answer: ok(schemas.publication, "The publication as it is now"),
  },
  {
    id: "listVersions",
    method: "GET",
    path: "/publications/{publication}/versions",
    group: PUBLISHING,
    scopes: read,
    summary: "The versions that are kept, newest first",
    answer: ok(schemas.publicationVersions, "Up to 50 versions of the last 90 days"),
  },
  {
    id: "goBackToVersion",
    method: "POST",
    path: "/publications/{publication}/versions/{version}/live",
    group: PUBLISHING,
    scopes: write,
    summary: "Show a kept version at the address, until someone publishes again",
    answer: ok(schemas.publication, "The publication as it is now"),
  },
  {
    id: "exportMemory",
    method: "GET",
    path: "/memory",
    group: QUALITY,
    scopes: read,
    summary: "Translation memory as TMX",
    query: [
      {
        name: "part",
        description: "Which file of a memory that needs several",
        schema: whole({ minimum: 1, maximum: 99_999 }),
      },
    ],
    answer: {
      status: 200,
      file: "application/xml",
      description: "The file. The header x-tessera-parts says how many parts there are",
    },
  },
  {
    id: "importMemory",
    method: "POST",
    path: "/memory",
    group: QUALITY,
    scopes: write,
    summary: "Import a TMX file into translation memory",
    body: schemas.memoryImportRequest,
    answer: ok(schemas.memoryImport, "What was saved and what was skipped, by reason"),
  },
  {
    id: "listThreads",
    method: "GET",
    path: "/comments",
    group: COMMENTS,
    scopes: read,
    summary: "Threads on the strings, newest first",
    query: [
      {
        name: "state",
        description: "open when left out",
        schema: oneOf(["open", "closed", "all"]),
      },
      {
        name: "lang",
        description: "One language, or empty for threads about the whole string",
        schema: text(),
      },
      cursor,
    ],
    answer: ok(schemas.comments, "One page of threads"),
  },
  {
    id: "writeComment",
    method: "POST",
    path: "/comments",
    group: COMMENTS,
    scopes: translate,
    summary: "Start a thread on a key, or answer one",
    body: schemas.commentRequest,
    answer: created(schemas.threadSaid, "The comment and its thread"),
  },
  {
    id: "changeThread",
    method: "PATCH",
    path: "/comments/{thread}",
    group: COMMENTS,
    scopes: translate,
    summary: "Close a thread, or open it again",
    body: schemas.threadChange,
    answer: ok(schemas.thread, "The thread as it is now"),
  },
  {
    id: "listProjects",
    method: "GET",
    path: "/projects",
    outsideProject: true,
    group: PERSONAL,
    scopes: read,
    summary: "The projects the key or the login opens",
    answer: ok(schemas.projects, "The projects, and what the caller may do in each"),
  },
  {
    id: "readInbox",
    method: "GET",
    path: "/inbox",
    outsideProject: true,
    group: PERSONAL,
    scopes: read,
    summary: "The latest notifications of the person who logged in",
    note: "An API key has no inbox.",
    query: [
      {
        name: "unread",
        description: "true leaves out what the person has read",
        schema: oneOf(["true", "false"]),
      },
    ],
    answer: ok(schemas.inbox, "Up to 30, newest first"),
  },
  {
    id: "markInboxRead",
    method: "POST",
    path: "/inbox/read",
    outsideProject: true,
    group: PERSONAL,
    scopes: read,
    summary: "Mark notifications as read",
    note: "An API key has no inbox.",
    body: schemas.inboxReadRequest,
    answer: ok(schemas.inboxRead, "They are read now"),
  },
];
