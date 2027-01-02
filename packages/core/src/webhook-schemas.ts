import { CONTEXT_LENGTH } from "./api";
import {
  type AnySchema,
  about,
  count,
  list,
  moment,
  nullable,
  oneOf,
  record,
  type Schema,
  text,
  yesNo,
} from "./json-schema";
import { ORIGINS, TRANSLATION_STATUSES } from "./status";
import type { WebhookEvent, WebhookEventType } from "./webhooks";

type DataOf<Type extends WebhookEventType, Event = WebhookEvent> = Event extends {
  type: infer Types;
  data: infer Data;
}
  ? Type extends Types
    ? Data
    : never
  : never;

const keyName = { key: text(), namespace: text() };
const keySource = record({
  id: text(),
  ...keyName,
  sourceText: text(),
  context: nullable(text({ maxLength: CONTEXT_LENGTH })),
  maxLength: nullable(count),
});
const threadName = {
  ...keyName,
  thread: text(),
  lang: about("null when it is about the whole string", nullable(text())),
};

export const WEBHOOK_DATA: {
  readonly [Type in WebhookEventType]: { about: string; data: Schema<DataOf<Type>> };
} = {
  "key.created": { about: "A key was added", data: keySource },
  "key.updated": {
    about: "The source text, context or length limit of a key changed",
    data: keySource,
  },
  "key.deleted": {
    about: "A key was moved to the trash",
    data: record({ id: text(), ...keyName }),
  },
  "key.restored": {
    about: "Keys came back from the trash",
    data: record({ keys: list(record(keyName)) }),
  },
  "translation.updated": {
    about: "One translation was written, drafted or approved",
    data: record({
      id: about("The id of the key", text()),
      ...keyName,
      lang: text(),
      text: text(),
      status: oneOf(TRANSLATION_STATUSES),
      origin: oneOf(ORIGINS),
      stale: yesNo,
    }),
  },
  "bulk.changed": {
    about: "Many strings changed at once. A large change is announced in several parts",
    data: record({
      operation: about("The same for every part of one change", text()),
      action: about("Such as approve, tag, delete or undo", text()),
      changed: count,
    }),
  },
  "import.completed": {
    about: "A file was imported. A file with every language is announced once per language",
    data: record({
      file: text(),
      namespace: text(),
      lang: text(),
      added: count,
      changed: count,
      deleted: count,
    }),
  },
  "comment.created": {
    about: "Someone started a thread or answered one",
    data: record({ ...threadName, comment: text(), text: text() }),
  },
  "thread.closed": { about: "A thread was closed", data: record(threadName) },
  "thread.reopened": { about: "A thread was opened again", data: record(threadName) },
  "publication.published": {
    about: "An address shows another version, a new one or an earlier one that was brought back",
    data: record({
      id: about("The id of the publication", text()),
      name: text(),
      version: count,
      texts: count,
      files: count,
    }),
  },
};

export const webhookBody = (type: string, data: AnySchema): AnySchema =>
  record({
    type: oneOf([type]),
    data,
    timestamp: moment,
    project: about("The project's address name", text()),
    by: about(
      "api for a change made with an API key, automatic for what Tessera did by itself, such as a draft by AI or publishing after a change",
      oneOf(["person", "api", "automatic"]),
    ),
  });
