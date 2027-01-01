import type { TextKey } from "~/i18n/text";

const KNOWN: readonly (readonly [RegExp, TextKey])[] = [
  [/invitation/i, "authError.SIGN_UP_BY_INVITATION"],
  [/verified|email_not_found|email_is_missing/i, "authError.ADDRESS_NOT_VERIFIED"],
  [/already_linked/i, "providerError.otherAccount"],
  [/not_linked|unable_to_link/i, "providerError.notLinked"],
  [/denied/i, "providerError.cancelled"],
];

export const providerErrorText = (error: string): TextKey =>
  KNOWN.find(([pattern]) => pattern.test(error))?.[1] ?? "providerError.failed";

export const readErrorParam = (search: Record<string, unknown>): { error?: string } =>
  typeof search.error === "string" ? { error: search.error.slice(0, 300) } : {};
