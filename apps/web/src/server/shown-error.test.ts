import { expect, test } from "vitest";
import { untranslated } from "~/i18n/text";
import { AuthzError } from "./authz";
import { InputError } from "./input-error";
import { Refusal } from "./refusal";

test("a refusal speaks English by itself and the reader's language when asked", () => {
  const error = new Refusal(409, "refusal.keyExists", { key: "home.title" });
  expect(error.status).toBe(409);
  expect(error.message).toBe(error.messageIn("en"));
  expect(error.message).toContain("home.title");
  expect(error.messageIn("vi")).toBe("Key home.title đã có trong dự án này.");
});

test("the name of a field is translated together with the sentence about it", () => {
  const error = new InputError("input.tooLong", { field: { key: "field.keyName" }, max: 200 });
  expect(error.messageIn("vi")).toBe("Tên key chỉ được dài tối đa 200 ký tự.");
});

test("a text that only the API sends stays English", () => {
  const error = new AuthzError(401, untranslated("This API key is not valid."));
  expect(error.messageIn("vi")).toBe("This API key is not valid.");
});
