import { describe, expect, test } from "vitest";
import { hasLetters, isSameText, waysToShow } from "./on-screen";

const isOn = (seen: string, text: string) => isSameText(seen, waysToShow(text, "json"));

describe("the ways an app can show a text", () => {
  test.each([
    ["Save", ["Save"]],
    ["Hello, {{name}}", ["Hello, …"]],
    ["<b>Pay</b> %s now", ["Pay … now"]],
    ["{count, plural, one {# file} other {# files}} left", ["… file left", "… files left"]],
  ])("%s", (text, ways) => {
    expect(waysToShow(text, "json")).toEqual(ways);
  });

  test("a text with a choice inside a choice has too many", () => {
    const inner = "{n, plural, one {# day} other {# days}}";

    expect(waysToShow(`{who, select, me {${inner}} other {x}}`, "icu")).toBeNull();
    expect(waysToShow(`${inner} ${inner}`, "icu")).toBeNull();
  });

  test("braces are text in a file without placeholders", () => {
    expect(waysToShow("Use {name}", "none")).toEqual(["Use {name}"]);
  });
});

describe("the text that was asked for", () => {
  test.each([
    ["Save", "Save"],
    ["SAVE", "Save"],
    ["Hello, Linh", "Hello, {{name}}"],
    ["3 files left", "{count, plural, one {# file} other {# files}} left"],
    ["Key: D minor", "Key"],
    ["Inbox (3)", "Inbox"],
    ["Your payment could not be", "Your payment could not be completed. Try another card."],
  ])("%s is %s", (seen, text) => {
    expect(isOn(seen, text)).toBe(true);
  });

  test.each([
    ["Change", "Charge"],
    ["Book shop", "Book"],
    ["Hello", "Hello, {{name}}, welcome"],
    ["", "Save"],
    ["Sav", "Save"],
  ])("%s is not %s", (seen, text) => {
    expect(isOn(seen, text)).toBe(false);
  });
});

test("a text without a letter cannot be looked for", () => {
  expect(hasLetters(waysToShow("{{name}} – %s", "json"))).toBe(false);
  expect(hasLetters(waysToShow("{{name}} – a", "json"))).toBe(true);
});
