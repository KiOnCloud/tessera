import { FILE_FORMAT_IDS, type FileFormatId, MAX_FILE_BYTES } from "@tessera/core/formats/types";
import { TRANSLATION_STATUSES } from "@tessera/core/status";
import { flag, language, namespaceOf, oneOf, text, wholeText } from "./input";

export function importOf(body: Record<string, unknown>, defaultFormat?: FileFormatId) {
  const file = {
    filename: text(body.filename, "field.fileName", 255),
    text: wholeText(body.text, "field.thisFile", MAX_FILE_BYTES),
    format:
      body.format === undefined && defaultFormat !== undefined
        ? defaultFormat
        : oneOf(body.format, FILE_FORMAT_IDS, "field.fileFormat"),
    namespace: namespaceOf(body.namespace),
  };
  if (oneOf(body.kind, ["source", "translation"], "field.kindOfFile") === "source") {
    return {
      file,
      kind: "source" as const,
      deleteRemoved:
        body.deleteRemoved === undefined ? false : flag(body.deleteRemoved, "field.deleteKeys"),
    };
  }
  return {
    file,
    kind: "translation" as const,
    lang: language(body.lang, "field.language"),
    status: oneOf(body.status, TRANSLATION_STATUSES, "field.importAs"),
  };
}
