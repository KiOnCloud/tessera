import type { Origin, TranslationStatus } from "./status";

export const WEBHOOK_EVENTS = [
  "key.created",
  "key.updated",
  "key.deleted",
  "key.restored",
  "translation.updated",
  "bulk.changed",
  "import.completed",
  "comment.created",
  "thread.closed",
  "thread.reopened",
  "publication.published",
] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number];

export const WEBHOOK_TEST = "webhook.test";

export const WEBHOOK_ID_HEADER = "webhook-id";
export const WEBHOOK_TIMESTAMP_HEADER = "webhook-timestamp";
export const WEBHOOK_SIGNATURE_HEADER = "webhook-signature";
export const WEBHOOK_SECRET_MARK = "whsec_";

export type KeyName = { key: string; namespace: string };
type KeySource = KeyName & {
  id: string;
  sourceText: string;
  context: string | null;
  maxLength: number | null;
};
type ThreadName = KeyName & { thread: string; lang: string | null };

export type WebhookEvent =
  | { type: "key.created" | "key.updated"; data: KeySource }
  | { type: "key.deleted"; data: KeyName & { id: string } }
  | { type: "key.restored"; data: { keys: KeyName[] } }
  | {
      type: "translation.updated";
      data: KeyName & {
        id: string;
        lang: string;
        text: string;
        status: TranslationStatus;
        origin: Origin;
        stale: boolean;
      };
    }
  | {
      type: "bulk.changed";
      data: { operation: string; action: string; changed: number };
    }
  | {
      type: "import.completed";
      data: {
        file: string;
        namespace: string;
        lang: string;
        added: number;
        changed: number;
        deleted: number;
      };
    }
  | { type: "comment.created"; data: ThreadName & { comment: string; text: string } }
  | { type: "thread.closed" | "thread.reopened"; data: ThreadName }
  | {
      type: "publication.published";
      data: { id: string; name: string; version: number; texts: number; files: number };
    }
  | { type: typeof WEBHOOK_TEST; data: { message: string } };

export type WebhookBody = WebhookEvent & {
  timestamp: string;
  project: string;
  by: "person" | "api" | "automatic";
};
