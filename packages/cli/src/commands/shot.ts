import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import type { ApiScreenshot } from "@tessera/core/api";
import { PICTURE_BYTES, readPicture } from "@tessera/core/picture";
import type { Client } from "../client";
import { type Context, Failure } from "../context";

type OfKey = { key: string; namespace: string | undefined };

const KILOBYTE = 1024;
const MEGABYTE = KILOBYTE * KILOBYTE;

const sizeOf = (bytes: number) =>
  bytes < MEGABYTE ? `${Math.ceil(bytes / KILOBYTE)} KB` : `${(bytes / MEGABYTE).toFixed(1)} MB`;

const lineOf = ({ id, name, width, height, size }: ApiScreenshot) =>
  `${id}  ${name}  ${width} × ${height}, ${sizeOf(size)}`;

export async function addShot(
  context: Context,
  client: Client,
  { file, ...at }: OfKey & { file: string },
): Promise<number> {
  const bytes = await readFile(resolve(context.cwd, file)).catch(() => {
    throw new Failure(`The file ${file} does not exist.`);
  });
  const shape = readPicture(bytes);
  if (shape === null) throw new Failure(`${file} is not a PNG, JPEG, WebP or GIF picture.`);
  if (bytes.byteLength > PICTURE_BYTES) {
    throw new Failure(`${file} is larger than ${PICTURE_BYTES / MEGABYTE} MB.`);
  }
  const keyId = await client.keyId(at.key, at.namespace);
  const added = await client.addScreenshot(keyId, {
    name: basename(file),
    bytes,
    type: shape.type,
  });
  context.out(`Added to ${at.key}: ${lineOf(added)}`);
  return 0;
}

export async function listShots(context: Context, client: Client, at: OfKey): Promise<number> {
  const screenshots = await client.screenshots(await client.keyId(at.key, at.namespace));
  if (screenshots.length === 0) context.out(`${at.key} has no screenshot.`);
  for (const screenshot of screenshots) {
    context.out(lineOf(screenshot));
    if (screenshot.description !== null) context.out(`  ${screenshot.description}`);
  }
  return 0;
}
