import type { TextChange } from "./formats/diff";
import type { FileBody } from "./formats/file-body";
import type { Entry, FormatId, FormatLoss } from "./formats/types";
import type { FileLoss } from "./formats/write-languages";
import type { TmxSkipReason } from "./memory/tmx";
import type { CheckId, CheckLevel } from "./qa/check-catalog";
import type { TranslationStatus } from "./status";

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

export type ApiThreadSaid = { commentId: string; thread: ApiThread };

export type ApiError = { error: string };

export const API_KEY_HEADER = "authorization";

export function apiPath(
  project: string,
  endpoint: "status" | "import" | "export" | "entries" | "memory" | "checks" | "comments",
): string {
  return `/api/v1/projects/${encodeURIComponent(project)}/${endpoint}`;
}
