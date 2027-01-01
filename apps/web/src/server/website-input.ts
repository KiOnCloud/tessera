import { InputError, text } from "./input";
import { MAX_WEBSITE_LENGTH, readWebsite } from "./website";

export function websiteOf(value: unknown): string {
  const website = readWebsite(text(value, "field.website", MAX_WEBSITE_LENGTH).trim());
  if (website === null) throw new InputError("input.website");
  return website;
}
