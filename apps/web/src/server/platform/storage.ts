export type StoredFile = { bytes: Uint8Array<ArrayBuffer>; contentType: string };

export type FileStorage = {
  put(path: string, file: StoredFile): Promise<void>;
  get(path: string): Promise<StoredFile | null>;
  remove(paths: readonly string[]): Promise<void>;
  removeUnder(folder: string): Promise<void>;
};

const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

export function checkedPath(path: string): string {
  if (!path.split("/").every((segment) => SEGMENT.test(segment))) {
    throw new Error(`"${path}" is not a path that file storage accepts`);
  }
  return path;
}
