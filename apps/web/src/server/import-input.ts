import { fileOfBody } from "@tessera/core/formats/file-body";
import {
  type FileData,
  FORMAT_IDS,
  FormatError,
  type FormatId,
  MAX_FILE_BYTES,
} from "@tessera/core/formats/types";
import { TRANSLATION_STATUSES } from "@tessera/core/status";
import { flag, InputError, language, namespaceOf, oneOf, text, wholeText } from "./input";

const MAX_BASE64_LENGTH = Math.ceil(MAX_FILE_BYTES / 3) * 4;
const KINDS = ["source", "translation", "every-language"] as const;

function fileDataOf(body: Record<string, unknown>): FileData {
  if (body.base64 === undefined) return wholeText(body.text, "field.thisFile", MAX_FILE_BYTES);
  const base64 = wholeText(body.base64, "field.thisFile", MAX_BASE64_LENGTH, MAX_FILE_BYTES);
  try {
    return fileOfBody({ base64 });
  } catch (error) {
    if (error instanceof FormatError) throw new InputError("input.brokenFile");
    throw error;
  }
}

export function importOf(body: Record<string, unknown>, defaultFormat?: FormatId) {
  const file = {
    filename: text(body.filename, "field.fileName", 255),
    data: fileDataOf(body),
    format:
      body.format === undefined && defaultFormat !== undefined
        ? defaultFormat
        : oneOf(body.format, FORMAT_IDS, "field.fileFormat"),
    namespace: namespaceOf(body.namespace),
  };
  const kind = oneOf(body.kind, KINDS, "field.kindOfFile");
  const deleteRemoved =
    body.deleteRemoved === undefined ? false : flag(body.deleteRemoved, "field.deleteKeys");
  if (kind === "source") return { file, kind, deleteRemoved };
  const status = oneOf(body.status, TRANSLATION_STATUSES, "field.importAs");
  return kind === "every-language"
    ? { file, kind, deleteRemoved, status }
    : { file, kind, lang: language(body.lang, "field.language"), status };
}

export type RequestedImport = ReturnType<typeof importOf>;
