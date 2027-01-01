import type { KEY_ACTIONS, TILE_ACTIONS } from "./bulk";
import type { NotificationKind } from "./comments";
import type { TextChange } from "./formats/diff";
import type { FileBody } from "./formats/file-body";
import type { Entry, FormatId, FormatLoss } from "./formats/types";
import type { FileLoss } from "./formats/write-languages";
import type { TmxSkipReason } from "./memory/tmx";
import type { Permission } from "./permissions";
import type { PictureType } from "./picture";
import type { CheckId, CheckLevel } from "./qa/check-catalog";
import type { GLOSSARY_KINDS } from "./qa/index";
import type { Origin, TileStatus, TranslationStatus } from "./status";

export type Sample<Item> = { total: number; items: Item[] };

export type FileNotes = {
  filename: string;
  namespace: string;
  format: FormatId;
  exportsAs: FormatId;
  reformatted: boolean;
  locale: string | null;
  losses: Sample<FormatLoss>;
};

export type SourcePreview = FileNotes & {
  kind: "source";
  added: Sample<string>;
  changed: Sample<TextChange>;
  removed: Sample<string>;
  contextChanged: number;
  unchanged: number;
  layoutChanged: boolean;
};

export type TranslationPreview = FileNotes & {
  kind: "translation";
  lang: string;
  status: TranslationStatus;
  added: Sample<string>;
  changed: Sample<TextChange>;
  statusOnly: Sample<string>;
  heldForReview: Sample<string>;
  unknown: Sample<string>;
  blank: number;
  unchanged: number;
};

export type EveryLanguagePreview = {
  kind: "every-language";
  filename: string;
  source: SourcePreview;
  translations: TranslationPreview[];
  otherLanguages: string[];
};

export type ImportPreview = SourcePreview | TranslationPreview | EveryLanguagePreview;

export type SourceResult = {
  added: number;
  changed: number;
  contextChanged: number;
  deleted: number;
  sentBackToReview: number;
  filledFromMemory: number;
};

export type TranslationResult = {
  added: number;
  changed: number;
  statusOnly: number;
  heldForReview: number;
};

export type ImportResult =
  | ({ kind: "source" } & SourceResult)
  | ({ kind: "translation" } & TranslationResult)
  | {
      kind: "every-language";
      source: SourceResult;
      translations: ({ lang: string } & TranslationResult)[];
      otherLanguages: string[];
    };

export type Coverage = {
  lang: string;
  total: number;
  approved: number;
  review: number;
  missing: number;
  percent: number;
};

export type ApiStatus = {
  project: {
    name: string;
    slug: string;
    sourceLang: string;
    fileFormat: FormatId;
    languages: string[];
    namespaces: string[];
    about: string | null;
    notes: Record<string, string>;
  };
  keys: number;
  coverage: Coverage[];
};

export type ApiImportRequest = FileBody & {
  filename: string;
  format?: FormatId;
  namespace?: string;
} & (
    | { kind: "source"; deleteRemoved?: boolean }
    | { kind: "translation"; lang: string; status: TranslationStatus }
    | { kind: "every-language"; deleteRemoved?: boolean; status: TranslationStatus }
  );

export type ApiImport =
  { dryRun: true; preview: ImportPreview } | { dryRun: false; result: ImportResult };

export type ApiEntries = { lang: string; entries: Entry[] };

export type ExportNotes = { losses: Sample<FileLoss> };

export const LOSSES_HEADER = "x-tessera-losses";

export type ApiMemoryImportRequest = { filename: string; text: string };

export type ApiMemoryImport = {
  saved: number;
  skipped: Partial<Record<TmxSkipReason | "other-language", number>>;
};

export const MEMORY_PARTS_HEADER = "x-tessera-parts";

export type CheckFinding = {
  keyId: string;
  key: string;
  namespace: string;
  lang: string;
  text: string;
  status: TranslationStatus;
  check: CheckId;
  level: CheckLevel;
  message: string;
  detail: string;
  fixable: boolean;
};

export type ApiChecks = {
  findings: CheckFinding[];
  checked: number;
  nextCursor: string | null;
};

export type ApiProofreadRequest = { languages?: string[]; skip?: number; dryRun?: boolean };

export type ApiProofread = { read: number; mistakes: number; notRead: number; left: number };

export type ApiComment = {
  id: string;
  author: { kind: "person" } | { kind: "key"; name: string };
  text: string;
  createdAt: string;
  editedAt: string | null;
};

export type ApiThread = {
  id: string;
  key: string;
  namespace: string;
  lang: string | null;
  open: boolean;
  comments: ApiComment[];
};

export type ApiComments = { threads: ApiThread[]; nextCursor: string | null };

export type ApiCommentRequest = {
  text: string;
  thread?: string;
  key?: string;
  namespace?: string;
  lang?: string | null;
};

export type ApiProjects = {
  projects: {
    name: string;
    slug: string;
    sourceLang: string;
    languages: string[];
    permission: Permission;
    mayTranslate: string[];
  }[];
};

export type ApiNotification = {
  project: string;
  thread: string;
  comment: string;
  kind: NotificationKind;
  key: string;
  namespace: string;
  lang: string | null;
  author: ApiComment["author"];
  text: string;
  createdAt: string;
  read: boolean;
};

export type ApiInbox = { notifications: ApiNotification[]; more: boolean };
export type ApiInboxReadRequest = { comments?: string[]; upTo?: string };
export type ApiInboxRead = { read: boolean };

export type ApiLoginRequest = { name: string };
export type ApiLogin = {
  device: string;
  code: string;
  page: string;
  expiresInSeconds: number;
  askAgainSeconds: number;
};
export type ApiLoginCollectRequest = { device: string };
export type ApiLoginState =
  { status: "pending" | "denied" | "expired" } | { status: "approved"; token: string };

export type ApiThreadSaid = { commentId: string; thread: ApiThread };

export const KEY_NAME_LENGTH = 200;
export const TEXT_LENGTH = 10_000;
export const CONTEXT_LENGTH = 1000;
export const SEARCH_LENGTH = 200;
export const KEYS_PER_PAGE = 50;
export const KEYS_PER_REQUEST = 500;
export const GLOSSARY_TERM_LENGTH = 200;
export const GLOSSARY_TEXT_LENGTH = 500;

export type ApiTranslation = {
  text: string;
  status: TranslationStatus;
  origin: Origin;
  stale: boolean;
};

export type ApiKeyEntry = {
  id: string;
  key: string;
  namespace: string;
  sourceText: string;
  context: string | null;
  maxLength: number | null;
  tags: string[];
  translations: Record<string, ApiTranslation>;
  openThreads: number;
};

export type ApiKeys = { keys: ApiKeyEntry[]; nextCursor: string | null };

export type ApiKeyRequest = {
  key: string;
  sourceText: string;
  namespace?: string;
  context?: string | null;
  maxLength?: number | null;
  tags?: string[];
};

export type ApiKeyChange = {
  sourceText?: string;
  context?: string | null;
  maxLength?: number | null;
  tags?: string[];
};

export type ApiKeyChanged = { key: ApiKeyEntry; sentBackToReview: number };

export type ApiTranslationRequest = { text?: string; status: TranslationStatus };

export type ApiTranslationSaved = { lang: string; translation: ApiTranslation };

export type ApiHistory = {
  entries: { text: string; status: TranslationStatus; origin: Origin; createdAt: string }[];
};

export type ApiSuggestions = {
  suggestions: {
    source: string;
    text: string;
    similarity: number;
    from: { kind: "key"; project: string; key: string } | { kind: "file"; name: string };
  }[];
};

export const SKIP_REASONS = [
  "no-translation",
  "has-translation",
  "not-in-memory",
  "differs-in-memory",
  "failed-check",
  "nothing-to-fix",
  "too-many-tags",
  "already-there",
  "name-taken",
  "changed-meanwhile",
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export type ApiKeyFilter = {
  status?: TileStatus;
  languages?: string[];
  search?: string;
  tags?: string;
  namespace?: string;
  comments?: "open";
};

export type ApiBulkRequest = {
  action: (typeof TILE_ACTIONS)[number] | (typeof KEY_ACTIONS)[number];
  keyIds?: string[];
  filter?: ApiKeyFilter;
  cursor?: string | null;
  languages?: string[];
  status?: TileStatus;
  checks?: CheckId[];
  tags?: string[];
  namespace?: string;
  dryRun?: boolean;
  operation?: string;
};

export type ApiBulk = {
  operation: string;
  dryRun: boolean;
  changed: number;
  skipped: Partial<Record<SkipReason, number>>;
  nextCursor: string | null;
};

export type ApiOperations = {
  operations: {
    id: string;
    action: string;
    createdAt: string;
    undone: boolean;
    items: number;
  }[];
};

export type ApiUndone = { restored: number; kept: number };

export type ApiTrash = {
  total: number;
  keys: {
    id: string;
    key: string;
    namespace: string;
    sourceText: string;
    deletedAt: string;
    translations: number;
  }[];
};

export type ApiKeyIds = { keyIds: string[] };
export type ApiRestored = { restored: number };
export type ApiPurged = { purged: number };

export type ApiScreenshot = {
  id: string;
  name: string;
  contentType: PictureType;
  size: number;
  width: number;
  height: number;
  description: string | null;
  createdAt: string;
};

export type ApiScreenshots = { screenshots: ApiScreenshot[] };

export type ApiPublishedFile = {
  path: string;
  url: string;
  lang: string;
  namespace: string;
  size: number;
};

export type ApiPublication = {
  id: string;
  name: string;
  url: string;
  format: FormatId;
  languages: string[] | null;
  namespaces: string[] | null;
  tags: string | null;
  onlyApproved: boolean;
  automatic: boolean;
  liveVersion: number;
  latestVersion: number;
  waiting: boolean;
  publishedAt: string | null;
  texts: number;
  files: ApiPublishedFile[];
  leftOut: Sample<FileLoss>;
  problem: string | null;
};

export type ApiPublications = { publications: ApiPublication[] };

export type ApiVersion = {
  number: number;
  live: boolean;
  createdAt: string;
  by: "person" | "api" | "automatic";
  texts: number;
  bytes: number;
  files: number;
  changedFiles: string[];
};

export type ApiVersions = { versions: ApiVersion[] };

export type LiveIndex = {
  version: number;
  publishedAt: string;
  sourceLanguage: string;
  languages: string[];
  files: { path: string; lang: string; namespace: string; hash: string }[];
};

export type ApiTags = { tags: { tag: string; keys: number }[] };

export type ApiTermRequest = {
  term: string;
  kind: (typeof GLOSSARY_KINDS)[number];
  caseSensitive?: boolean;
  note?: string | null;
  translations?: Record<string, string>;
};

export type ApiTerm = {
  id: string;
  term: string;
  kind: (typeof GLOSSARY_KINDS)[number];
  caseSensitive: boolean;
  note: string | null;
  translations: Record<string, string>;
};

export type ApiGlossary = { terms: ApiTerm[] };

export type ApiFindingChange = {
  keyId: string;
  lang: string;
  check: CheckId;
  detail: string;
  ignored: boolean;
};

export type ApiFindingChanged = { ignored: boolean };

export type ApiThreadChange = { open: boolean };

export type ApiError = { error: string };

export const API_KEY_HEADER = "authorization";

export function apiPath(
  project: string,
  endpoint:
    | "status"
    | "import"
    | "export"
    | "entries"
    | "memory"
    | "checks"
    | "checks/proofread"
    | "comments"
    | "keys"
    | `keys/${string}/screenshots`
    | "publications"
    | `publications/${string}/publish`
    | `publications/${string}/versions`
    | `publications/${string}/versions/${number}/live`,
): string {
  return `/api/v1/projects/${encodeURIComponent(project)}/${endpoint}`;
}
