import { createTestStorage } from "tessera:test-db";
import { expect, test } from "vitest";

const png = { bytes: new Uint8Array([137, 80, 78, 71]), contentType: "image/png" };

test("a stored file comes back with its bytes and type, and can be replaced", async () => {
  const storage = await createTestStorage();
  expect(await storage.get("projects/p1/a.png")).toBeNull();
  await storage.put("projects/p1/a.png", png);
  expect(await storage.get("projects/p1/a.png")).toEqual(png);
  const text = { bytes: new TextEncoder().encode("{}"), contentType: "application/json" };
  await storage.put("projects/p1/a.png", text);
  expect(await storage.get("projects/p1/a.png")).toEqual(text);
});

test("files go one by one or with everything in their folder", async () => {
  const storage = await createTestStorage();
  const paths = ["projects/p1/a.png", "projects/p1/deep/b.png", "projects/p10/c.png"];
  for (const path of paths) await storage.put(path, png);
  await storage.remove(["projects/p1/a.png", "projects/p1/never-stored.png"]);
  expect(await storage.get("projects/p1/a.png")).toBeNull();
  await storage.removeUnder("projects/p1");
  expect(await storage.get("projects/p1/deep/b.png")).toBeNull();
  expect(await storage.get("projects/p10/c.png")).toEqual(png);
  await storage.removeUnder("projects/never-stored");
});

test("a path cannot leave the storage", async () => {
  const storage = await createTestStorage();
  for (const path of ["../secret", "projects/../../secret", "/etc/passwd", "a//b", ".env", ""]) {
    await expect(storage.get(path)).rejects.toThrow("file storage");
    await expect(storage.put(path, png)).rejects.toThrow("file storage");
    await expect(storage.removeUnder(path)).rejects.toThrow("file storage");
  }
});
