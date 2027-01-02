import { type FileData, FormatError } from "./types";

export type FileBody = { text: string } | { base64: string };

const BYTES_AT_ONCE = 0x8000;

export function bodyOfFile(data: FileData): FileBody {
  if (typeof data === "string") return { text: data };
  try {
    return { text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data) };
  } catch {
    const pieces: string[] = [];
    for (let at = 0; at < data.length; at += BYTES_AT_ONCE) {
      pieces.push(String.fromCharCode(...data.subarray(at, at + BYTES_AT_ONCE)));
    }
    return { base64: btoa(pieces.join("")) };
  }
}

export function fileOfBody(body: FileBody): FileData {
  if ("text" in body) return body.text;
  try {
    return Uint8Array.from(atob(body.base64), (character) => character.charCodeAt(0));
  } catch {
    throw new FormatError("The file did not arrive whole. Send it again.");
  }
}
