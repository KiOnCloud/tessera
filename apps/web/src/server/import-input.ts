import { FILE_FORMAT_IDS, type FileFormatId, MAX_FILE_BYTES } from "@tessera/core/formats/types";
import { TRANSLATION_STATUSES } from "@tessera/core/status";
import { flag, language, namespaceOf, oneOf, text, wholeText } from "./input";

export function importOf(body: Record<string, unknown>, defaultFormat?: FileFormatId) {
  const file = {
    filename: text(body.filename, "File name", 255),
    text: wholeText(body.text, "This file", MAX_FILE_BYTES),
    format:
      body.format === undefined && defaultFormat !== undefined
        ? defaultFormat
        : oneOf(body.format, FILE_FORMAT_IDS, "File format"),
    namespace: namespaceOf(body.namespace),
  };
  if (oneOf(body.kind, ["source", "translation"], "Kind of file") === "source") {
    return {
      file,
      kind: "source" as const,
      deleteRemoved:
        body.deleteRemoved === undefined ? false : flag(body.deleteRemoved, "Delete keys"),
    };
  }
  return {
    file,
    kind: "translation" as const,
    lang: language(body.lang, "Language"),
    status: oneOf(body.status, TRANSLATION_STATUSES, "Import as"),
  };
}
