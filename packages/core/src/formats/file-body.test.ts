import { expect, test } from "vitest";
import { bodyOfFile, fileOfBody } from "./file-body";
import { FormatError } from "./types";

test("a UTF-8 file travels as text and keeps its byte order mark", () => {
  const bytes = new TextEncoder().encode('\uFEFF{"a": "Xin chào"}');
  expect(bodyOfFile(bytes)).toEqual({ text: '\uFEFF{"a": "Xin chào"}' });
});

test("a file that is not UTF-8 travels as base64 and arrives byte for byte", () => {
  const bytes = Uint8Array.from({ length: 100_000 }, (_, at) => (at * 7) % 256);
  const body = bodyOfFile(bytes);
  expect(body).toHaveProperty("base64");
  expect(fileOfBody(body)).toEqual(bytes);
});

test("base64 that cannot be read is refused", () => {
  expect(() => fileOfBody({ base64: "not base64!" })).toThrow(FormatError);
});
