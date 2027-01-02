import { describe, expect, test } from "vitest";
import { formatsIn } from "./formats";
import { isLocale, isTextKey, piecesIn, show, textIn, untranslated } from "./text";

const en = textIn("en");
const vi = textIn("vi");

describe("textIn", () => {
  test("each language gives its own text for the same key", () => {
    expect(en("common.save")).toBe("Save");
    expect(vi("common.save")).toBe("Lưu");
  });

  test("a value takes the place of its name, and a number in it is not grouped", () => {
    expect(en("common.editNamed", { name: "vi {x} <b>" })).toBe("Edit vi {x} <b>");
    expect(en("common.editNamed", { name: 2000 })).toBe("Edit 2000");
  });

  test("a count picks the plural form of the language and is written its way", () => {
    expect(en("strings.selection", { count: 1 })).toBe("1 key selected");
    expect(en("strings.selection", { count: 1200 })).toBe("1,200 keys selected");
    expect(vi("strings.selection", { count: 1 })).toBe("Đã chọn 1 key");
    expect(vi("strings.selection", { count: 1200 })).toBe("Đã chọn 1.200 key");
  });

  test("a message given as a value is written in the same language", () => {
    const values = { email: "a@b.test", role: { key: "roleName.translator" } } as const;
    expect(en("workspace.signedInAs", values)).toBe(
      "You are signed in as a@b.test with the translator role.",
    );
    expect(vi("workspace.signedInAs", values)).toBe(
      "Bạn đang đăng nhập bằng a@b.test với vai trò người dịch.",
    );
  });

  test("a value that is missing or has the wrong type is an error", () => {
    expect(() => en("common.editNamed")).toThrow("The value {name} was not given.");
    expect(() => en("strings.selection", { count: "3" })).toThrow(
      "The value {count} must be a number.",
    );
  });
});

test("a text with no translation reads the same in every language", () => {
  expect(show("vi", untranslated("The file is not JSON."))).toBe("The file is not JSON.");
  expect(show("vi", { key: "common.cancel" })).toBe("Hủy");
});

test("a sentence with an element in it is given as pieces, in the order of the language", () => {
  expect(piecesIn("en", "projects.source", { lang: "en" })).toEqual([
    { tag: null, text: "Source " },
    { tag: "code", text: "en" },
  ]);
  expect(piecesIn("vi", "invite.summary", { workspace: "<b>", role: "x", email: "y" })).toEqual([
    { tag: null, text: "Bạn được mời vào " },
    { tag: "strong", text: "<b>" },
    { tag: null, text: " với vai trò x. Lời mời dành cho y." },
  ]);
});

test("numbers and dates follow the language", () => {
  const at = new Date("2026-03-09T20:15:00Z");
  expect(formatsIn("en").number(12345)).toBe("12,345");
  expect(formatsIn("vi").number(12345)).toBe("12.345");
  expect(formatsIn("en").utcDay(at)).toBe("Mar 9, 2026");
  expect(formatsIn("vi").utcDay(at)).toBe("9 thg 3, 2026");
  expect(formatsIn("en").month(at.getTime())).toBe("March 2026");
});

test("only the languages and keys of the catalogue are accepted", () => {
  expect(isLocale("vi")).toBe(true);
  expect(isLocale("fr")).toBe(false);
  expect(isLocale(undefined)).toBe(false);
  expect(isTextKey("common.save")).toBe(true);
  expect(isTextKey("toString")).toBe(false);
});
