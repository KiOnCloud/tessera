import { OAuthProblem } from "./oauth-problem";
import { readRedirectAddress } from "./redirect-address";

const MAX_NAME_LENGTH = 80;
const MAX_REDIRECTS = 20;
const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

type Given = Readonly<Record<string, unknown>>;

export const recordOf = (value: unknown): Given | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Given) : null;

export function shownName(given: unknown, instead: string): string {
  const name = typeof given === "string" ? given.replace(UNSEEN, "").trim() : "";
  return (name === "" ? instead : name).slice(0, MAX_NAME_LENGTH);
}

export function redirectsOf(given: unknown): string[] {
  const addresses = Array.isArray(given) ? given.map(readRedirectAddress) : [];
  const usable = addresses.filter((address) => address !== null);
  if (usable.length === 0 || usable.length !== addresses.length || usable.length > MAX_REDIRECTS) {
    throw new OAuthProblem(
      "invalid_redirect_uri",
      "Give redirect_uris: https addresses, http on this computer, or the scheme of an app.",
    );
  }
  return usable;
}
