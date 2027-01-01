import { expect, test } from "vitest";
import { localeAtSignIn, localeCookie, localeOf, localeOfPerson } from "./locale";

const from = (headers: Record<string, string>) => localeOf(new Headers(headers));

test("the chosen language wins over what the browser asks for", () => {
  expect(from({ cookie: "a=1; tessera_locale=vi; b=2", "accept-language": "en" })).toBe("vi");
  expect(from({ cookie: "tessera_locale=en", "accept-language": "vi" })).toBe("en");
});

test("a cookie that names no interface language is ignored", () => {
  expect(from({ cookie: "tessera_locale=fr", "accept-language": "vi-VN" })).toBe("vi");
  expect(from({ cookie: "not_tessera_locale=vi" })).toBe("en");
  expect(from({ cookie: "tessera_locale" })).toBe("en");
});

test("the browser's order of preference decides, with its weights", () => {
  expect(from({ "accept-language": "vi-VN,vi;q=0.9,en;q=0.8" })).toBe("vi");
  expect(from({ "accept-language": "vi;q=0.3, en-GB;q=0.9" })).toBe("en");
  expect(from({ "accept-language": "ja, VI;q=0.5, en;q=0.4" })).toBe("vi");
  expect(from({ "accept-language": "vi;q=0, en;q=0.1" })).toBe("en");
});

test("English answers a visitor whose languages are not spoken here", () => {
  expect(from({})).toBe("en");
  expect(from({ "accept-language": "ja, *;q=0.5" })).toBe("en");
  expect(from({ "accept-language": "vi;q=abc" })).toBe("en");
});

test("who signs in gets their own language, not the one of the person before", () => {
  const before = { cookie: `tessera_locale=${localeOfPerson("en")}`, "accept-language": "vi" };
  expect(from(before)).toBe("en");
  expect(localeAtSignIn(new Headers(before), "vi")).toBe("vi");
  expect(localeAtSignIn(new Headers(before), null)).toBe("vi");
  expect(localeAtSignIn(new Headers({ cookie: "tessera_locale=en" }), "vi")).toBe("en");
});

test("the cookie is sent back on every page and read again", () => {
  const cookie = localeCookie("vi");
  expect(cookie).toContain("Path=/");
  expect(cookie).toContain("SameSite=Lax");
  expect(from({ cookie: cookie.split(";")[0] ?? "" })).toBe("vi");
});
