import { PICTURE_BYTES } from "@tessera/core/picture";
import { expect, test } from "vitest";
import { pictureOf } from "../../test/picture";
import { pictureResponse, readUpload } from "./screenshots";

const upload = (body: BodyInit, filename?: string, headers = {}) =>
  new Request(
    `https://tessera.test/upload${filename === undefined ? "" : `?${new URLSearchParams({ filename })}`}`,
    { method: "POST", body, headers },
  );
const { bytes } = pictureOf(320, 200);

test("the content says what a picture is, not what its sender calls it", async () => {
  const read = await readUpload(
    upload(bytes, "..\\home/me/Trang chủ.jpg", { "content-type": "text/html" }),
  );

  expect(read).toMatchObject({
    name: "Trang chủ.jpg",
    shape: { type: "image/png", width: 320, height: 200 },
  });
  expect((await readUpload(upload(bytes))).name).toBe("screenshot.png");
});

test("a page that calls itself a picture is refused", async () => {
  const page = upload("<script>alert(1)</script>", "a.png", { "content-type": "image/png" });

  await expect(readUpload(page)).rejects.toThrow("This is not a PNG, JPEG, WebP or GIF picture.");
});

test("no more than the limit is read, whatever the sender says about the length", async () => {
  let sent = 0;
  const endless = new ReadableStream<Uint8Array>({
    pull: (controller) => {
      sent += 1;
      controller.enqueue(new Uint8Array(1024 * 1024));
    },
  });
  const request = new Request("https://tessera.test/upload", {
    method: "POST",
    body: endless,
    duplex: "half",
  } as RequestInit);

  await expect(readUpload(request)).rejects.toThrow("larger than 5 MB");
  expect(sent).toBeLessThan(10);
  const declared = upload(bytes, "a.png", { "content-length": String(PICTURE_BYTES + 1) });
  await expect(readUpload(declared)).rejects.toThrow("larger than 5 MB");
});

test("a picture is served so that no browser runs it or keeps it for others", () => {
  const response = pictureResponse({
    about: {
      id: "s1",
      name: 'Trang "chủ"\r\nx: y.png',
      contentType: "image/png",
      size: bytes.byteLength,
      width: 320,
      height: 200,
      description: null,
      createdAt: "2026-03-01T09:00:00.000Z",
    },
    file: { bytes, contentType: "text/html" },
  });

  expect(Object.fromEntries(response.headers)).toMatchObject({
    "content-type": "image/png",
    "content-disposition": "inline; filename*=UTF-8''Trang%20%22ch%E1%BB%A7%22%0D%0Ax%3A%20y.png",
    "content-security-policy": "default-src 'none'; sandbox",
    "x-content-type-options": "nosniff",
  });
  expect(response.headers.get("cache-control")).toContain("private");
});
