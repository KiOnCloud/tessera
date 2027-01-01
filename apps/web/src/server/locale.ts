import { isLocale, LOCALES, type Locale } from "~/i18n/text";

export const LOCALE_COOKIE = "tessera_locale";
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

const OF_A_PERSON = ".person";

export const localeOfPerson = (locale: Locale): string => `${locale}${OF_A_PERSON}`;

export const localeCookie = (value: string): string =>
  `${LOCALE_COOKIE}=${value}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax`;

export const localeCookieOptions = {
  path: "/",
  maxAge: ONE_YEAR_SECONDS,
  sameSite: "lax",
} as const;

type CookieChoice = { locale: Locale; by: "visitor" | "person" };

function readCookie(headers: Headers): CookieChoice | null {
  for (const pair of (headers.get("cookie") ?? "").split(";")) {
    const [name, value = ""] = pair.split("=", 2).map((part) => part.trim());
    if (name !== LOCALE_COOKIE) continue;
    const ofPerson = value.endsWith(OF_A_PERSON);
    const locale = ofPerson ? value.slice(0, -OF_A_PERSON.length) : value;
    if (isLocale(locale)) return { locale, by: ofPerson ? "person" : "visitor" };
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

const browserLocale = (headers: Headers): Locale =>
  preferred(headers.get("accept-language") ?? "") ?? LOCALES[0];

export const localeOf = (headers: Headers): Locale =>
  readCookie(headers)?.locale ?? browserLocale(headers);

export function localeAtSignIn(headers: Headers, stored: Locale | null): Locale {
  const cookie = readCookie(headers);
  if (cookie?.by === "visitor") return cookie.locale;
  return stored ?? browserLocale(headers);
}
