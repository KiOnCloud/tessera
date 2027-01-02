import { expect, test } from "vitest";
import { languageToEdit, readPageRequest } from "./page-request";

const press = {
  tessera: "edit",
  version: 1,
  address: "https://tessera.test/live/abc",
  language: "vi-VN",
  languages: ["vi-VN", "vi", "en"],
  strings: [{ namespace: "default", key: "pay", language: "vi", where: "text", seen: true }],
};

test("a press of a page names the website, the address and the strings", () => {
  expect(readPageRequest("https://shop.example.org", press)).toEqual({
    website: "https://shop.example.org",
    address: press.address,
    languages: press.languages,
    strings: [{ namespace: "default", name: "pay" }],
  });
});

test.each([
  ["another message", { ...press, tessera: "ready" }],
  ["another version", { ...press, version: 2 }],
  ["no address", { ...press, address: 3 }],
  ["no strings", { ...press, strings: [] }],
  ["strings without a key", { ...press, strings: [{ namespace: "default" }, null, "x"] }],
  ["no object", "edit"],
  ["nothing", null],
])("%s is no press", (_, data) => {
  expect(readPageRequest("https://shop.example.org", data)).toBeNull();
});

test("a page without an address of its own cannot ask", () => {
  expect(readPageRequest("null", press)).toBeNull();
  expect(readPageRequest("http://shop.example.org", press)).toBeNull();
});

test("a page that asks for very many strings gets the first ones", () => {
  const many = Array.from({ length: 50 }, (_, n) => ({ namespace: "default", key: `k${n}` }));
  const request = readPageRequest("http://localhost:3000", { ...press, strings: many });
  expect(request?.strings).toHaveLength(20);
});

test("the language of the page is edited, or the closest one that the project has", () => {
  const project = { sourceLang: "en", languages: ["vi", "ja"] };
  expect(languageToEdit(["vi-VN", "vi", "en"], project)).toBe("vi");
  expect(languageToEdit(["fr", "en"], project)).toBe("en");
  expect(languageToEdit(["fr"], project)).toBe("en");
});
