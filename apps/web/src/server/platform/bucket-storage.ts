import { checkedPath, type FileStorage } from "./storage";

const REMOVED_AT_ONCE = 1000;

export function createBucketStorage(bucket: R2Bucket): FileStorage {
  return {
    put: async (path, file) => {
      await bucket.put(checkedPath(path), file.bytes, {
        httpMetadata: { contentType: file.contentType },
      });
    },
    get: async (path) => {
      const found = await bucket.get(checkedPath(path));
      if (found === null) return null;
      return {
        bytes: new Uint8Array(await found.arrayBuffer()),
        contentType: found.httpMetadata?.contentType ?? "application/octet-stream",
      };
    },
    remove: async (paths) => {
      const checked = paths.map(checkedPath);
      for (let start = 0; start < checked.length; start += REMOVED_AT_ONCE) {
        await bucket.delete(checked.slice(start, start + REMOVED_AT_ONCE));
      }
    },
    removeUnder: async (folder) => {
      const prefix = `${checkedPath(folder)}/`;
      for (;;) {
        const { objects } = await bucket.list({ prefix, limit: REMOVED_AT_ONCE });
        if (objects.length === 0) return;
        await bucket.delete(objects.map((object) => object.key));
      }
    },
  };
}
