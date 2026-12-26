import { expect, test } from "vitest";
import { readSettings } from "./settings";

test("sign-up is by invitation unless the operator opens it", () => {
  expect(readSettings({}).signupMode).toBe("invite");
  expect(readSettings({ SIGNUP_MODE: "open" }).signupMode).toBe("open");
});

test("an unknown sign-up mode stops the server instead of opening sign-up", () => {
  expect(() => readSettings({ SIGNUP_MODE: "public" })).toThrow('"invite" or "open"');
});

test("the allow-list is trimmed, lower-cased and free of empty entries", () => {
  expect(readSettings({ SIGNUP_ALLOWLIST: " Ana@Example.com, ,bo@example.com," })).toMatchObject({
    signupAllowlist: ["ana@example.com", "bo@example.com"],
  });
});

test("blank values count as unset and the app URL loses its trailing slash", () => {
  expect(readSettings({ MAIL_FROM: "  ", APP_URL: "https://tms.example.com/" })).toMatchObject({
    mailFrom: undefined,
    appUrl: "https://tms.example.com",
  });
});
