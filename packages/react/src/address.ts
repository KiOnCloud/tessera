import { fileOf, type Strings } from "./texts.ts";

export type Listed = { file: string; path: string; hash: string };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const base = (from: string) => from.replace(/\/+$/, "");
export const indexAddress = (from: string) => `${base(from)}/index.json`;
export const fileAddress = (from: string, { path }: Listed) =>
  `${base(from)}/${path.split("/").map(encodeURIComponent).join("/")}`;

export function readIndex(raw: string): Listed[] {
  const index: unknown = JSON.parse(raw);
  if (!isObject(index) || !Array.isArray(index.files)) throw new Error("It lists no files.");
  return index.files.flatMap((entry: unknown) => {
    if (!isObject(entry)) return [];
    const { path, lang, namespace, hash } = entry;
    return typeof path === "string" &&
      typeof lang === "string" &&
      typeof namespace === "string" &&
      typeof hash === "string"
      ? [{ file: fileOf(namespace, lang), path, hash }]
      : [];
  });
}

export function readStrings(raw: string): Strings {
  const strings: unknown = JSON.parse(raw);
  if (!isObject(strings)) throw new Error("It holds no texts.");
  return strings as Strings;
}

export async function bodyOf(answer: Response): Promise<string> {
  if (!answer.ok) throw new Error(`It answered with status ${answer.status}.`);
  return answer.text();
}

export const reasonOf = (error: unknown) => (error instanceof Error ? error.message : "no answer");
