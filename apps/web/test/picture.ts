import type { NewPicture } from "../src/server/repo/screenshots";

export function pictureOf(width = 320, height = 200, mark = 0): NewPicture {
  const bytes = new Uint8Array(40);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  view.setUint8(39, mark);
  return { name: `screen-${mark}.png`, bytes, shape: { type: "image/png", width, height } };
}
