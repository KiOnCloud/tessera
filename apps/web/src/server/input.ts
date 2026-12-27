import { parseLanguageTags } from "./language-tags";

export class InputError extends Error {
  readonly status = 400;

  constructor(message: string) {
    super(message);
    this.name = "InputError";
  }
}

export function fields(input: unknown): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new InputError("The request body must be an object.");
  }
  return { ...input };
}

export function text(value: unknown, label: string, maxLength = 200): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new InputError(`${label} is required.`);
  }
  if (value.length > maxLength) {
    throw new InputError(`${label} must be at most ${maxLength} characters.`);
  }
  return value;
}

export function textList(value: unknown, label: string, maxItems = 50): string[] {
  if (!Array.isArray(value) || value.length > maxItems) {
    throw new InputError(`${label} must be a list of at most ${maxItems} items.`);
  }
  return value.map((item) => text(item, label, 35));
}

export function oneOf<const Options extends readonly string[]>(
  value: unknown,
  options: Options,
  label: string,
): Options[number] {
  const match = options.find((option) => option === value);
  if (match === undefined) {
    throw new InputError(`${label} must be one of: ${options.join(", ")}.`);
  }
  return match;
}

export function plainText(value: unknown, label: string, maxLength: number): string {
  if (typeof value !== "string") {
    throw new InputError(`${label} must be text.`);
  }
  if (value.length > maxLength) {
    throw new InputError(`${label} must be at most ${maxLength} characters.`);
  }
  return value;
}

export function optionalText(value: unknown, label: string, maxLength: number): string | null {
  if (value === undefined || value === null) return null;
  const given = plainText(value, label, maxLength).trim();
  return given === "" ? null : given;
}

export function optionalWholeNumber(
  value: unknown,
  label: string,
  range: { min: number; max: number },
): number | null {
  if (value === undefined || value === null || value === "") return null;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < range.min ||
    value > range.max
  ) {
    throw new InputError(`${label} must be a whole number from ${range.min} to ${range.max}.`);
  }
  return value;
}

export function languageList(value: unknown, label: string, maxItems = 100): string[] {
  try {
    return parseLanguageTags(textList(value, label, maxItems));
  } catch (error) {
    if (error instanceof InputError) throw error;
    throw new InputError(error instanceof Error ? error.message : `${label} are not valid.`);
  }
}

export function language(value: unknown, label: string): string {
  const [tag] = languageList([value], label);
  if (tag === undefined) throw new InputError(`${label} is required.`);
  return tag;
}

export function wholeText(value: unknown, label: string, maxBytes: number): string {
  if (typeof value !== "string" || value === "") {
    throw new InputError(`${label} is empty.`);
  }
  if (value.length > maxBytes || new TextEncoder().encode(value).length > maxBytes) {
    throw new InputError(
      `${label} is larger than ${Math.floor(maxBytes / (1024 * 1024))} MB. Split it into smaller files.`,
    );
  }
  return value;
}

export function flag(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") {
    throw new InputError(`${label} must be true or false.`);
  }
  return value;
}

export function textByLanguage(
  value: unknown,
  label: string,
  maxLength: number,
): Record<string, string> {
  const entries = Object.entries(fields(value));
  if (entries.length > 100) {
    throw new InputError(`${label} cover at most 100 languages.`);
  }
  return Object.fromEntries(
    entries.map(([tag, given]) => [language(tag, label), plainText(given, label, maxLength)]),
  );
}
