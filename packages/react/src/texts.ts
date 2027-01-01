export type Strings = { readonly [key: string]: string | Strings };
export type Files = { readonly [file: string]: Strings };
export type Texts = ReadonlyMap<string, string>;

export const DEFAULT_NAMESPACE = "default";
const LONGEST_TAG = 35;
const MOST_SUBTAGS = 5;

export const fileOf = (namespace: string, language: string) =>
  namespace === DEFAULT_NAMESPACE ? language : `${namespace}/${language}`;

export const namespaceOfFile = (file: string) =>
  file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : DEFAULT_NAMESPACE;

export function withParents(language: string): string[] {
  const subtags = language.split("-");
  if (language.length > LONGEST_TAG || subtags.length > MOST_SUBTAGS) return [];
  return subtags.map((_, dropped) => subtags.slice(0, subtags.length - dropped).join("-"));
}

export function languagesToTry(
  language: string,
  fallback: string | readonly string[] = [],
): string[] {
  const all = [language, ...(typeof fallback === "string" ? [fallback] : fallback)];
  return [...new Set(all.flatMap(withParents))];
}

const flattened = new WeakMap<Strings, Texts>();

export function flat(strings: Strings): Texts {
  const known = flattened.get(strings);
  if (known !== undefined) return known;
  const texts = new Map<string, string>();
  const add = (group: Strings, before: string) => {
    for (const [name, value] of Object.entries(group)) {
      if (typeof value === "string") {
        if (value !== "") texts.set(before + name, value);
      } else if (typeof value === "object" && value !== null) add(value, `${before}${name}.`);
    }
  };
  add(strings, "");
  flattened.set(strings, texts);
  return texts;
}

export const textsIn = (files: Files, file: string): Texts | undefined => {
  const strings = Object.hasOwn(files, file) ? files[file] : undefined;
  return strings === undefined ? undefined : flat(strings);
};

export const sameTexts = (a: Texts | undefined, b: Texts | undefined): boolean =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    a.size === b.size &&
    [...a].every(([key, text]) => b.get(key) === text));
