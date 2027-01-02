import { expect, test } from "vitest";
import { mentionAt, peopleFor, withMention } from "./mention-model";

const people = [
  { id: "1", name: "Linh Trần" },
  { id: "2", name: "Đào Anh" },
  { id: "3", name: "Trang" },
];

test("a name is looked for from the sign to the caret, outside addresses and on one line", () => {
  expect(mentionAt("ask @li", 7)).toEqual({ from: 4, typed: "li" });
  expect(mentionAt("ask @li now", 7)).toEqual({ from: 4, typed: "li" });
  expect(mentionAt("@", 1)).toEqual({ from: 0, typed: "" });
  expect(mentionAt("me@li", 5)).toBeNull();
  expect(mentionAt("@ li", 4)).toBeNull();
  expect(mentionAt("@li\nnext", 8)).toBeNull();
  expect(mentionAt("nobody", 6)).toBeNull();
});

test("people are found by the start of any of their names, with or without accents", () => {
  const found = (typed: string) => peopleFor(people, typed).map(({ id }) => id);
  expect(found("")).toEqual(["1", "2", "3"]);
  expect(found("tr")).toEqual(["1", "3"]);
  expect(found("dao")).toEqual(["2"]);
  expect(found("linh trần")).toEqual(["1"]);
  expect(found("linh trần ")).toEqual([]);
});

test("a picked person replaces what was typed and keeps the rest", () => {
  expect(withMention("ask @li now", { from: 4, typed: "li" }, "Linh  Trần")).toEqual({
    text: "ask @Linh Trần now",
    caret: 15,
  });
});
