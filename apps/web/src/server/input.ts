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
