import * as fc from "fast-check";
import { expect, test } from "vitest";
import { readPicture } from "./picture";

const ascii = (text: string) => [...text].map((letter) => letter.charCodeAt(0));
const big = (value: number, bytes: number) =>
  Array.from({ length: bytes }, (_, index) => (value >>> (8 * (bytes - 1 - index))) & 0xff);
const little = (value: number, bytes: number) => big(value, bytes).reverse();

const png = (width: number, height: number) => [
  ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  ...big(13, 4),
  ...ascii("IHDR"),
  ...big(width, 4),
  ...big(height, 4),
];
const gif = (width: number, height: number) => [
  ...ascii("GIF89a"),
  ...little(width, 2),
  ...little(height, 2),
];
const jpeg = (width: number, height: number, frame = 0xc0) => [
  ...[0xff, 0xd8],
  ...[0xff, 0xe0, ...big(4, 2), 0xff, 0xc0],
  ...[0xff, 0xff, 0xc4, ...big(3, 2), 0],
  ...[0xff, frame, ...big(11, 2), 8, ...big(height, 2), ...big(width, 2)],
];
const webp = (kind: string, rest: readonly number[]) => [
  ...ascii("RIFF"),
  ...little(0, 4),
  ...ascii("WEBP"),
  ...ascii(kind),
  ...little(0, 4),
  ...rest,
];
const lossless = (width: number, height: number) =>
  webp("VP8L", [0x2f, ...little((width - 1) | ((height - 1) << 14), 4)]);
const lossy = (width: number, height: number) =>
  webp("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, ...little(width, 2), ...little(height, 2)]);
const extended = (width: number, height: number) =>
  webp("VP8X", [0, 0, 0, 0, ...little(width - 1, 3), ...little(height - 1, 3)]);

const read = (bytes: readonly number[]) => readPicture(Uint8Array.from(bytes));

test.each([
  ["a PNG", "image/png", png],
  ["a GIF", "image/gif", gif],
  ["a JPEG", "image/jpeg", jpeg],
  ["a progressive JPEG", "image/jpeg", (w: number, h: number) => jpeg(w, h, 0xc2)],
  ["a lossy WebP", "image/webp", lossy],
  ["a lossless WebP", "image/webp", lossless],
  ["an extended WebP", "image/webp", extended],
])("%s is known by its content, with its size", (_what, type, make) => {
  expect(read(make(1280, 720))).toEqual({ type, width: 1280, height: 720 });
});

test.each([
  ["a page", ascii("<html><script>alert(1)</script></html>")],
  ["a drawing that can hold scripts", ascii('<svg xmlns="http://www.w3.org/2000/svg"/>')],
  ["a picture that stops before its size", png(10, 10).slice(0, 18)],
  ["a JPEG without a frame", jpeg(10, 10).slice(0, 10)],
  ["a picture without an area", png(0, 10)],
  ["another RIFF file", [...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WAVEfmt ")]],
  ["nothing", []],
])("%s is no picture", (_what, bytes) => {
  expect(read(bytes)).toBeNull();
});

test("no bytes make it fail or run forever", async () => {
  const starts = [png(1, 1), gif(1, 1), jpeg(1, 1), lossy(1, 1), lossless(1, 1), [0xff, 0xd8]];
  await fc.assert(
    fc.property(fc.constantFrom(...starts), fc.nat(40), fc.uint8Array(), (start, kept, rest) => {
      const shape = read([...start.slice(0, kept), ...rest]);
      expect(shape === null || shape.width > 0).toBe(true);
    }),
  );
});
