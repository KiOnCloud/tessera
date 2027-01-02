import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { checkedPath, type FileStorage } from "./storage";

const TYPE_SUFFIX = ".content-type";

const isMissing = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "ENOENT";

async function writeWhole(path: string, content: Uint8Array | string): Promise<void> {
  const unfinished = `${path}.${crypto.randomUUID()}.unfinished`;
  await writeFile(unfinished, content);
  await rename(unfinished, path);
}

export function createDirectoryStorage(root: string): FileStorage {
  const placeOf = (path: string) => join(root, checkedPath(path));
  return {
    put: async (path, file) => {
      const place = placeOf(path);
      await mkdir(dirname(place), { recursive: true });
      await writeWhole(`${place}${TYPE_SUFFIX}`, file.contentType);
      await writeWhole(place, file.bytes);
    },
    get: async (path) => {
      const place = placeOf(path);
      try {
        const [bytes, contentType] = await Promise.all([
          readFile(place),
          readFile(`${place}${TYPE_SUFFIX}`, "utf8"),
        ]);
        return { bytes: new Uint8Array(bytes), contentType };
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },
    remove: async (paths) => {
      for (const path of paths) {
        const place = placeOf(path);
        await rm(place, { force: true });
        await rm(`${place}${TYPE_SUFFIX}`, { force: true });
      }
    },
    removeUnder: async (folder) => {
      await rm(placeOf(folder), { recursive: true, force: true });
    },
  };
}
