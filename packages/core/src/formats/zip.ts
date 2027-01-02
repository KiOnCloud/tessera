import { Inflate, zipSync } from "fflate";
import { FormatError } from "./types";

export const MAX_UNPACKED_BYTES = 20 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 1000;

type PackedEntry = {
  name: string;
  method: number;
  checksum: number;
  size: number;
  packed: Uint8Array;
};

const END_SIGNATURE = 0x06054b50;
const DIRECTORY_SIGNATURE = 0x02014b50;
const ENTRY_SIGNATURE = 0x04034b50;
const END_LENGTH = 22;
const DIRECTORY_LENGTH = 46;
const ENTRY_LENGTH = 30;
const MAX_COMMENT_LENGTH = 0xffff;
const STORED = 0;
const DEFLATED = 8;
const ENCRYPTED_FLAG = 1;
const INPUT_PIECE = 16 * 1024;
const FIXED_TIME = new Date(1980, 0, 1);

const damaged = () => new FormatError("The ZIP archive of the file is damaged. Save it again.");
const tooLarge = () =>
  new FormatError("The file unpacks to more than 20 MB. Split it into several files.");

const CHECKSUMS = Uint32Array.from({ length: 256 }, (_, byte) => {
  let checksum = byte;
  for (let bit = 0; bit < 8; bit++) {
    checksum = checksum & 1 ? 0xedb88320 ^ (checksum >>> 1) : checksum >>> 1;
  }
  return checksum;
});

function checksumOf(bytes: Uint8Array): number {
  let checksum = 0xffffffff;
  for (const byte of bytes) {
    checksum = (CHECKSUMS[(checksum ^ byte) & 0xff] ?? 0) ^ (checksum >>> 8);
  }
  return (checksum ^ 0xffffffff) >>> 0;
}

function endOfDirectory(view: DataView): number {
  const last = view.byteLength - END_LENGTH;
  for (let at = last; at >= Math.max(0, last - MAX_COMMENT_LENGTH); at--) {
    if (view.getUint32(at, true) === END_SIGNATURE) return at;
  }
  throw damaged();
}

function readDirectory(bytes: Uint8Array): PackedEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = endOfDirectory(view);
  const count = view.getUint16(end + 10, true);
  if (count > MAX_ZIP_ENTRIES) {
    throw new FormatError(`The file is an archive of more than ${MAX_ZIP_ENTRIES} files.`);
  }
  const entries: PackedEntry[] = [];
  const decoder = new TextDecoder();
  let at = view.getUint32(end + 16, true);
  for (let index = 0; index < count; index++) {
    if (at + DIRECTORY_LENGTH > end || view.getUint32(at, true) !== DIRECTORY_SIGNATURE) {
      throw damaged();
    }
    if (view.getUint16(at + 8, true) & ENCRYPTED_FLAG) {
      throw new FormatError("The file has a password. Save it without one.");
    }
    const packedSize = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const nameStart = at + DIRECTORY_LENGTH;
    const entryStart = view.getUint32(at + 42, true);
    if (
      entryStart + ENTRY_LENGTH > bytes.length ||
      view.getUint32(entryStart, true) !== ENTRY_SIGNATURE
    ) {
      throw damaged();
    }
    const start =
      entryStart +
      ENTRY_LENGTH +
      view.getUint16(entryStart + 26, true) +
      view.getUint16(entryStart + 28, true);
    if (start + packedSize > bytes.length) throw damaged();
    entries.push({
      name: decoder.decode(bytes.subarray(nameStart, nameStart + nameLength)),
      method: view.getUint16(at + 10, true),
      checksum: view.getUint32(at + 16, true),
      size: view.getUint32(at + 24, true),
      packed: bytes.subarray(start, start + packedSize),
    });
    at = nameStart + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

function inflate({ packed, size }: PackedEntry): Uint8Array {
  const unpacked = new Uint8Array(size);
  let length = 0;
  const stream = new Inflate((piece) => {
    if (length + piece.length > size) throw damaged();
    unpacked.set(piece, length);
    length += piece.length;
  });
  for (let at = 0; at < packed.length; at += INPUT_PIECE) {
    const isLast = at + INPUT_PIECE >= packed.length;
    try {
      stream.push(packed.subarray(at, at + INPUT_PIECE), isLast);
    } catch {
      throw damaged();
    }
  }
  if (length !== size) throw damaged();
  return unpacked;
}

function unpackEntry(entry: PackedEntry): Uint8Array {
  if (entry.method !== STORED && entry.method !== DEFLATED) throw damaged();
  const bytes = entry.method === STORED ? entry.packed : inflate(entry);
  if (bytes.length !== entry.size || checksumOf(bytes) !== entry.checksum) throw damaged();
  return bytes;
}

export function unpackZip(bytes: Uint8Array): Map<string, Uint8Array> {
  const entries = readDirectory(bytes);
  const total = entries.reduce((sum, { size }) => sum + size, 0);
  if (total > MAX_UNPACKED_BYTES) throw tooLarge();
  const files = new Map<string, Uint8Array>();
  for (const entry of entries) {
    if (files.has(entry.name) || entry.name === "__proto__") throw damaged();
    files.set(entry.name, unpackEntry(entry));
  }
  return files;
}

export const packZip = (files: ReadonlyMap<string, Uint8Array>): Uint8Array =>
  zipSync(Object.fromEntries(files), { mtime: FIXED_TIME });
