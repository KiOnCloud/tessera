import type { ApiScreenshot } from "@tessera/core/api";
import { PICTURE_BYTES, PICTURE_NAME_LENGTH, readPicture } from "@tessera/core/picture";
import { InputError, optionalText } from "./input";
import type { StoredFile } from "./platform/storage";
import type { NewPicture } from "./repo/screenshots";

const MEGABYTE = 1024 * 1024;
const KEPT_FOR_SECONDS = 3600;

const tooLarge = () =>
  new InputError("input.pictureTooLarge", { megabytes: PICTURE_BYTES / MEGABYTE });

async function readAtMost(request: Request, most: number): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(request.headers.get("content-length") ?? 0) > most) throw tooLarge();
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of request.body ?? []) {
    size += part.byteLength;
    if (size > most) throw tooLarge();
    parts.push(part);
  }
  const whole = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.byteLength;
  }
  return whole;
}

const lastPart = (path: string) => path.split(/[\\/]/).at(-1) ?? path;

export async function readUpload(request: Request): Promise<NewPicture> {
  const given = new URL(request.url).searchParams.get("filename") ?? undefined;
  const filename = optionalText(given, "field.fileName", PICTURE_NAME_LENGTH);
  const bytes = await readAtMost(request, PICTURE_BYTES);
  const shape = readPicture(bytes);
  if (shape === null) throw new InputError("input.notAPicture");
  const name = filename === null ? "" : lastPart(filename);
  return { name: name || `screenshot.${shape.type.slice("image/".length)}`, bytes, shape };
}

export function pictureResponse({ about, file }: { about: ApiScreenshot; file: StoredFile }) {
  return new Response(new Blob([file.bytes]), {
    headers: {
      "content-type": about.contentType,
      "content-length": String(file.bytes.byteLength),
      "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(about.name)}`,
      "content-security-policy": "default-src 'none'; sandbox",
      "cross-origin-resource-policy": "same-origin",
      "x-content-type-options": "nosniff",
      "cache-control": `private, max-age=${KEPT_FOR_SECONDS}`,
    },
  });
}
