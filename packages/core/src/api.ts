import type { TextChange } from "./formats/diff";
import type { FileFormatId } from "./formats/types";
import type { TmxSkipReason } from "./memory/tmx";
import type { CheckId, CheckLevel } from "./qa/check-catalog";
import type { TranslationStatus } from "./status";

export type Sample<Item> = { total: number; items: Item[] };

export type FileNotes = {
  filename: string;
  namespace: string;
  format: FileFormatId;
  exportsAs: FileFormatId;
  reformatted: boolean;
  locale: string | null;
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
    fileFormat: FileFormatId;
    languages: string[];
    namespaces: string[];
  };
  keys: number;
  coverage: Coverage[];
};

export type ApiImportRequest =
  | {
      kind: "source";
      filename: string;
      text: string;
      format?: FileFormatId;
      namespace?: string;
      deleteRemoved?: boolean;
    }
  | {
      kind: "translation";
      filename: string;
      text: string;
      format?: FileFormatId;
      namespace?: string;
      lang: string;
      status: TranslationStatus;
    };

export type ApiImport =
  | { dryRun: true; preview: SourcePreview | TranslationPreview }
  | {
      dryRun: false;
      result: ({ kind: "source" } & SourceResult) | ({ kind: "translation" } & TranslationResult);
    };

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

export type ApiError = { error: string };

export const API_KEY_HEADER = "authorization";

export function apiPath(
  project: string,
  endpoint: "status" | "import" | "export" | "memory" | "checks",
): string {
  return `/api/v1/projects/${encodeURIComponent(project)}/${endpoint}`;
}
