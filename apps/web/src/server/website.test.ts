import { expect, test } from "vitest";
import { readWebsite } from "./website";

test.each([
  ["https://shop.example.org/cart?x=1", "https://shop.example.org"],
  ["https://Shop.Example.org:443", "https://shop.example.org"],
  ["https://shop.example.org:8443/", "https://shop.example.org:8443"],
  ["http://localhost:3000/", "http://localhost:3000"],
  ["http://127.0.0.1:5173", "http://127.0.0.1:5173"],
])("%s is the website %s", (address, website) => {
  expect(readWebsite(address)).toBe(website);
});

test.each([
  "http://shop.example.org",
  "http://localhost.example.org",
  "shop.example.org",
  "null",
  "file:///etc/hosts",
  "javascript:alert(1)",
  "data:text/html,x",
  "",
  `https://shop.example.org/${"a".repeat(300)}`,
])("%s is no website", (address) => {
  expect(readWebsite(address)).toBeNull();
});
