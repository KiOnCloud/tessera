import { DEFAULT_NAMESPACE, isNamespace, NAMESPACE_MAX_LENGTH } from "@tessera/core/namespaces";
import { readTagFilter, readTags, TagError, type TagFilter } from "@tessera/core/tags";
import { type Message, type TextKey, untranslated } from "~/i18n/text";
import { InputError } from "./input-error";
import { parseLanguageTags } from "./language-tags";

export { InputError };

export type Field = TextKey | Message;

const named = (field: Field): Message => (typeof field === "string" ? { key: field } : field);

export function fields(input: unknown): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new InputError("input.notObject");
  }
  return { ...input };
}

export function text(value: unknown, field: Field, maxLength = 200): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new InputError("input.required", { field: named(field) });
  }
  if (value.length > maxLength) {
    throw new InputError("input.tooLong", { field: named(field), max: maxLength });
  }
  return value;
}

export function textList(value: unknown, field: Field, maxItems = 50): string[] {
  if (!Array.isArray(value) || value.length > maxItems) {
    throw new InputError("input.list", { field: named(field), max: maxItems });
  }
  return value.map((item) => text(item, field, 35));
}

export function idList(value: unknown, field: Field, maxItems: number): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > maxItems) {
    throw new InputError("input.idList", { field: named(field), max: maxItems });
  }
  return [...new Set(value.map((item) => text(item, field, 60)))];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function newId(value: unknown, field: Field): string {
  const given = text(value, field, 36);
  if (!UUID.test(given)) throw new InputError("input.uuid", { field: named(field) });
  return given;
}

export function tagList(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 100) {
    throw new InputError("input.tagList");
  }
  return asInput(() => readTags(value.map((tag) => plainText(tag, "field.tag", 200))));
}

export function tagFilter(value: unknown): TagFilter | null {
  const given = optionalText(value, "field.tags", 4000);
  return given === null ? null : asInput(() => readTagFilter(given));
}

function asInput<Result>(read: () => Result): Result {
  try {
    return read();
  } catch (error) {
    if (error instanceof TagError) throw new InputError(untranslated(error.message));
    throw error;
  }
}

export function oneOf<const Options extends readonly string[]>(
  value: unknown,
  options: Options,
  field: Field,
): Options[number] {
  const match = options.find((option) => option === value);
  if (match === undefined) {
    throw new InputError("input.oneOf", { field: named(field), options: options.join(", ") });
  }
  return match;
}

export function plainText(value: unknown, field: Field, maxLength: number): string {
  if (typeof value !== "string") {
    throw new InputError("input.text", { field: named(field) });
  }
  if (value.length > maxLength) {
    throw new InputError("input.tooLong", { field: named(field), max: maxLength });
  }
  return value;
}

export function optionalText(value: unknown, field: Field, maxLength: number): string | null {
  if (value === undefined || value === null) return null;
  const given = plainText(value, field, maxLength).trim();
  return given === "" ? null : given;
}

export function optionalWholeNumber(
  value: unknown,
  field: Field,
  range: { min: number; max: number },
): number | null {
  if (value === undefined || value === null || value === "") return null;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < range.min ||
    value > range.max
  ) {
    throw new InputError("input.wholeNumber", { field: named(field), ...range });
  }
  return value;
}

export function wholeNumber(value: unknown, field: Field): number {
  const range = { min: 0, max: Number.MAX_SAFE_INTEGER };
  const given = optionalWholeNumber(value, field, range);
  if (given === null) throw new InputError("input.required", { field: named(field) });
  return given;
}

export function languageList(value: unknown, field: Field, maxItems = 100): string[] {
  return parseLanguageTags(textList(value, field, maxItems));
}

export function language(value: unknown, field: Field): string {
  const [tag] = languageList([value], field);
  if (tag === undefined) throw new InputError("input.required", { field: named(field) });
  return tag;
}

export function wholeText(
  value: unknown,
  field: Field,
  maxBytes: number,
  namedLimit = maxBytes,
): string {
  if (typeof value !== "string" || value === "") {
    throw new InputError("input.empty", { field: named(field) });
  }
  if (value.length > maxBytes || new TextEncoder().encode(value).length > maxBytes) {
    throw new InputError("input.tooLarge", {
      field: named(field),
      megabytes: Math.floor(namedLimit / (1024 * 1024)),
    });
  }
  return value;
}

export function flag(value: unknown, field: Field): boolean {
  if (typeof value !== "boolean") {
    throw new InputError("input.flag", { field: named(field) });
  }
  return value;
}

export function textByLanguage(
  value: unknown,
  field: Field,
  maxLength: number,
): Record<string, string> {
  const entries = Object.entries(fields(value));
  if (entries.length > 100) {
    throw new InputError("input.tooManyLanguages", { field: named(field) });
  }
  return Object.fromEntries(
    entries.map(([tag, given]) => [language(tag, field), plainText(given, field, maxLength)]),
  );
}

export function cursorOf(value: unknown): { name: string; id: string } | null {
  if (value == null) return null;
  const cursor = fields(value);
  return { name: text(cursor.name, "field.cursor", 200), id: text(cursor.id, "field.cursor", 60) };
}

export function namespaceOf(value: unknown): string {
  const given = optionalText(value, "field.namespace", 200) ?? DEFAULT_NAMESPACE;
  if (!isNamespace(given)) throw new InputError("input.namespace", { max: NAMESPACE_MAX_LENGTH });
  return given;
}

export const optionalNamespace = (value: unknown): string | undefined =>
  optionalText(value, "field.namespace", 200) === null ? undefined : namespaceOf(value);

export type ProjectInput = { slug: string } & Record<string, unknown>;

export const slugOf = (input: ProjectInput) => ({
  slug: text(fields(input).slug, "field.project", 60),
});
