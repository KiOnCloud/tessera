import { BOM } from "./text-edits";
import { FormatError } from "./types";

export type Encoding = "utf-8" | "utf-16le" | "utf-16be" | "latin1";

type DecodedText = { text: string; encoding: Encoding };

function encodingOf(bytes: Uint8Array): Encoding {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le";
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be";
  return "utf-8";
}

function decodeUtf16(bytes: Uint8Array, littleEndian: boolean): string {
  if (bytes.length % 2 !== 0) {
    throw new FormatError("The file is cut off in the middle of a character. Save it again.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pieces: string[] = [];
  for (let at = 0; at < bytes.length; at += 2) {
    pieces.push(String.fromCharCode(view.getUint16(at, littleEndian)));
  }
  return pieces.join("");
}

function encodeUtf16(text: string, littleEndian: boolean): Uint8Array {
  const bytes = new Uint8Array(text.length * 2);
  const view = new DataView(bytes.buffer);
  for (let at = 0; at < text.length; at++) {
    view.setUint16(at * 2, text.charCodeAt(at), littleEndian);
  }
  return bytes;
}

export function decodeText(bytes: Uint8Array, allowsLatin1: boolean): DecodedText {
  const encoding = encodingOf(bytes);
  if (encoding !== "utf-8") {
    return { text: decodeUtf16(bytes, encoding === "utf-16le"), encoding };
  }
  try {
    return {
      text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
      encoding,
    };
  } catch {
    if (!allowsLatin1) {
      throw new FormatError("The file is not encoded as UTF-8 or UTF-16. Save it as UTF-8.");
    }
    return {
      text: Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""),
      encoding: "latin1",
    };
  }
}

export function encodeText({ text, encoding }: DecodedText): Uint8Array {
  if (encoding === "utf-16le" || encoding === "utf-16be") {
    return encodeUtf16(text, encoding === "utf-16le");
  }
  if (encoding === "latin1") return Uint8Array.from(text, (character) => character.charCodeAt(0));
  return new TextEncoder().encode(text);
}

export const withoutBom = (text: string) => (text.startsWith(BOM) ? text.slice(1) : text);
