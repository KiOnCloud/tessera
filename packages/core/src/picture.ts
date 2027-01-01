export const PICTURE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export type PictureType = (typeof PICTURE_TYPES)[number];
export type PictureShape = { type: PictureType; width: number; height: number };

export const PICTURE_BYTES = 5 * 1024 * 1024;
export const PICTURES_PER_KEY = 10;
export const PICTURE_NAME_LENGTH = 200;

const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_START = [0xff, 0xd8, 0xff];
const KEYFRAME_START = [0x9d, 0x01, 0x2a];
const LOSSLESS_START = 0x2f;
const SEGMENT = 0xff;
const WITHOUT_LENGTH = (marker: number) => marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8);
const NOT_A_FRAME = [0xc4, 0xc8, 0xcc];
const isFrame = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && !NOT_A_FRAME.includes(marker);

const startsWith = (bytes: Uint8Array, expected: readonly number[], at = 0) =>
  expected.every((byte, index) => bytes[at + index] === byte);

const lettersAt = (bytes: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...bytes.subarray(at, at + length));

const low24 = (view: DataView, at: number) =>
  view.getUint16(at, true) + view.getUint8(at + 2) * 0x10000;

function readJpeg(view: DataView): PictureShape | null {
  let at = 2;
  while (view.getUint8(at) === SEGMENT) {
    const marker = view.getUint8(at + 1);
    if (marker === SEGMENT) {
      at += 1;
    } else if (WITHOUT_LENGTH(marker)) {
      at += 2;
    } else if (isFrame(marker)) {
      return {
        type: "image/jpeg",
        width: view.getUint16(at + 7),
        height: view.getUint16(at + 5),
      };
    } else {
      at += 2 + view.getUint16(at + 2);
    }
  }
  return null;
}

function readWebp(bytes: Uint8Array, view: DataView): PictureShape | null {
  const type = "image/webp";
  switch (lettersAt(bytes, 12, 4)) {
    case "VP8X":
      return { type, width: low24(view, 24) + 1, height: low24(view, 27) + 1 };
    case "VP8L": {
      if (view.getUint8(20) !== LOSSLESS_START) return null;
      const bits = view.getUint32(21, true);
      return { type, width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    case "VP8 ":
      return startsWith(bytes, KEYFRAME_START, 23)
        ? {
            type,
            width: view.getUint16(26, true) & 0x3fff,
            height: view.getUint16(28, true) & 0x3fff,
          }
        : null;
    default:
      return null;
  }
}

function readShape(bytes: Uint8Array): PictureShape | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (startsWith(bytes, PNG_START) && lettersAt(bytes, 12, 4) === "IHDR") {
    return { type: "image/png", width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (startsWith(bytes, JPEG_START)) return readJpeg(view);
  if (["GIF87a", "GIF89a"].includes(lettersAt(bytes, 0, 6))) {
    return {
      type: "image/gif",
      width: view.getUint16(6, true),
      height: view.getUint16(8, true),
    };
  }
  return lettersAt(bytes, 0, 4) === "RIFF" && lettersAt(bytes, 8, 4) === "WEBP"
    ? readWebp(bytes, view)
    : null;
}

export function readPicture(bytes: Uint8Array): PictureShape | null {
  try {
    const shape = readShape(bytes);
    return shape !== null && shape.width > 0 && shape.height > 0 ? shape : null;
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}
