import { describe, expect, test } from "vitest";
import { destinationOf, isRegistered, readRedirectAddress, withAnswer } from "./redirect-address";

describe("addresses an app may register", () => {
  test.each([
    "https://app.example.com/callback",
    "https://app.example.com/callback?tenant=1",
    "http://localhost:3118/callback",
    "http://127.0.0.1/callback",
    "http://[::1]:8080/callback",
    "cursor://anysphere.cursor-retrieval/oauth/callback",
  ])("%s is accepted as it is", (address) => {
    expect(readRedirectAddress(address)).toBe(address);
  });

  test.each([
    "http://app.example.com/callback",
    "http://localhost.evil.example/callback",
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "data:text/html,hi",
    "file:///etc/passwd",
    "https://user:word@app.example.com/",
    "https://app.example.com/#part",
    "https://app.example.com/#",
    "/callback",
    "",
    `https://app.example.com/${"a".repeat(500)}`,
    42,
  ])("%s is refused", (address) => {
    expect(readRedirectAddress(address)).toBeNull();
  });
});

describe("an address is one of the registered ones", () => {
  test("only when it is the same, letter for letter", () => {
    const registered = ["https://app.example.com/callback"];
    expect(isRegistered("https://app.example.com/callback", registered)).toBe(true);
    expect(isRegistered("https://app.example.com/callback/", registered)).toBe(false);
    expect(isRegistered("https://app.example.com/callback?x=1", registered)).toBe(false);
    expect(isRegistered("https://app.example.com:8443/callback", registered)).toBe(false);
  });

  test("but a program on this computer may listen on any port", () => {
    const registered = ["http://127.0.0.1/callback", "http://localhost:1/cb"];
    expect(isRegistered("http://127.0.0.1:53211/callback", registered)).toBe(true);
    expect(isRegistered("http://localhost:53211/cb", registered)).toBe(true);
    expect(isRegistered("http://127.0.0.1:53211/other", registered)).toBe(false);
    expect(isRegistered("http://localhost:53211/callback", registered)).toBe(false);
  });
});

test("the answer is added to the address and leaves its own query alone", () => {
  const answer = { code: "a b", state: null, iss: "https://t.example" };
  const query = "code=a+b&iss=https%3A%2F%2Ft.example";
  expect(withAnswer("https://a.example/cb", answer)).toBe(`https://a.example/cb?${query}`);
  expect(withAnswer("https://a.example/cb?x=%20", answer)).toBe(
    `https://a.example/cb?x=%20&${query}`,
  );
  expect(withAnswer("app://cb?", answer)).toBe(`app://cb?${query}`);
});

test("a person is told where an address leads", () => {
  expect(destinationOf("https://app.example.com:8443/cb")).toEqual({
    kind: "site",
    name: "app.example.com:8443",
  });
  expect(destinationOf("http://127.0.0.1:5000/cb")).toEqual({ kind: "computer" });
  expect(destinationOf("cursor://x/cb")).toEqual({ kind: "app", name: "cursor" });
});
