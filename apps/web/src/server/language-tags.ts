import { InputError } from "./input-error";

const languageTag = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

export function parseLanguageTags(values: readonly string[]): string[] {
  const tags = [...new Set(values.map((value) => value.trim()).filter((value) => value !== ""))];
  const invalid = tags.find((tag) => !languageTag.test(tag));
  if (invalid !== undefined) {
    throw new InputError("input.languageCode", { code: invalid });
  }
  return tags;
}
