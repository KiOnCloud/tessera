import { expect, test } from "vitest";
import { hashToken, randomToken, sameInConstantTime } from "./secret-token";

test("a token is 256 random bits that are safe in a URL and a header", () => {
  const tokens = new Set(Array.from({ length: 50 }, randomToken));
  expect(tokens.size).toBe(50);
  for (const token of tokens) expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
});

test("a hash is stable, and differs from the token and from the hash of another token", async () => {
  const token = randomToken();
  expect(await hashToken(token)).toBe(await hashToken(token));
  expect(await hashToken(token)).not.toBe(token);
  expect(await hashToken(token)).not.toBe(await hashToken(randomToken()));
  expect(await hashToken("abc")).toBe("ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0");
});

test("two texts are the same only when every character matches", () => {
  expect(sameInConstantTime("abc", "abc")).toBe(true);
  expect(sameInConstantTime("abc", "abd")).toBe(false);
  expect(sameInConstantTime("abc", "abcd")).toBe(false);
  expect(sameInConstantTime("ab", "ba")).toBe(false);
  expect(sameInConstantTime("", "")).toBe(true);
});
