import { isLocale, LOCALES, type Locale } from "~/i18n/text";

export const LOCALE_COOKIE = "tessera_locale";
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

export const localeCookie = (locale: Locale): string =>
  `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax`;

export const localeCookieOptions = {
  path: "/",
  maxAge: ONE_YEAR_SECONDS,
  sameSite: "lax",
} as const;

export function chosenLocale(headers: Headers): Locale | null {
  for (const pair of (headers.get("cookie") ?? "").split(";")) {
    const [name, value] = pair.split("=", 2).map((part) => part.trim());
    if (name === LOCALE_COOKIE && isLocale(value)) return value;
  }
  return null;
}

type Preference = { language: string; weight: number };

function preferenceOf(part: string): Preference {
  const [tag = "", ...parameters] = part.split(";").map((piece) => piece.trim());
  const quality = parameters.find((parameter) => parameter.startsWith("q="));
  const weight = quality === undefined ? 1 : Number(quality.slice(2));
  return {
    language: tag.toLowerCase().split("-")[0] ?? "",
    weight: Number.isFinite(weight) ? weight : 0,
  };
}

function preferred(acceptLanguage: string): Locale | null {
  const wanted = acceptLanguage
    .split(",")
    .map(preferenceOf)
    .filter(({ weight }) => weight > 0)
    .sort((a, b) => b.weight - a.weight);
  for (const { language } of wanted) {
    if (isLocale(language)) return language;
  }
  return null;
}

export function localeOf(headers: Headers): Locale {
  return chosenLocale(headers) ?? preferred(headers.get("accept-language") ?? "") ?? LOCALES[0];
}
