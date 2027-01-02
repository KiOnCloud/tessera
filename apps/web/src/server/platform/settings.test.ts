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

test("AI drafting is off without a key and uses the default model with no limit", () => {
  expect(readSettings({}).ai).toEqual({
    apiKey: undefined,
    baseUrl: undefined,
    model: "claude-sonnet-5-6",
    monthlyTileLimit: null,
    secondReaders: [],
  });
});

test("the operator chooses the model, the monthly limit and the API address", () => {
  expect(
    readSettings({
      ANTHROPIC_API_KEY: " key ",
      ANTHROPIC_BASE_URL: "https://gateway.example.com/",
      AI_MODEL: "claude-haiku-5-5",
      AI_MONTHLY_CELL_LIMIT: "2000",
    }).ai,
  ).toEqual({
    apiKey: "key",
    baseUrl: "https://gateway.example.com",
    model: "claude-haiku-5-5",
    monthlyTileLimit: 2000,
    secondReaders: [],
  });
});

test("a monthly limit that is not a whole number stops the server instead of lifting the limit", () => {
  expect(() => readSettings({ AI_MONTHLY_CELL_LIMIT: "2k" })).toThrow("whole number");
  expect(() => readSettings({ AI_MONTHLY_CELL_LIMIT: "-1" })).toThrow("whole number");
});

test("blank values count as unset and the app URL loses its trailing slash", () => {
  expect(readSettings({ MAIL_FROM: "  ", APP_URL: "https://tms.example.com/" })).toMatchObject({
    mailFrom: undefined,
    appUrl: "https://tms.example.com",
  });
});

test("a sign-in provider is on when both its id and its secret are set", () => {
  expect(readSettings({}).providers).toEqual({ clients: {}, standInUrl: undefined });
  expect(
    readSettings({ GOOGLE_CLIENT_ID: " id ", GOOGLE_CLIENT_SECRET: "secret" }).providers.clients,
  ).toEqual({ google: { clientId: "id", clientSecret: "secret" } });
  expect(() => readSettings({ GITHUB_CLIENT_ID: "id" })).toThrow(
    "GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET",
  );
});

test("webhooks reach no private host unless the operator names it", () => {
  expect(readSettings({}).webhookPrivateHosts).toEqual([]);
  expect(readSettings({ WEBHOOK_PRIVATE_HOSTS: " CI.internal, ,10.0.0.8" })).toMatchObject({
    webhookPrivateHosts: ["ci.internal", "10.0.0.8"],
  });
});

test("other AI vendors are out of the settings until the operator turns them on", () => {
  const asked = {
    AI_SECOND_MODELS: "openai/a-model, google/b-model",
    OPENAI_API_KEY: "one",
    GEMINI_API_KEY: "two",
    GEMINI_BASE_URL: "https://gemini.test/",
  };
  expect(readSettings(asked).ai.secondReaders).toEqual([]);
  expect(readSettings({ ...asked, FEATURES: "ai-vendors" }).ai.secondReaders).toEqual([
    { vendor: "openai", model: "a-model", apiKey: "one", baseUrl: undefined },
    { vendor: "google", model: "b-model", apiKey: "two", baseUrl: "https://gemini.test" },
  ]);
});

test.each([
  [{}, "must name a model"],
  [{ AI_SECOND_MODELS: "a-model" }, "vendor/model"],
  [{ AI_SECOND_MODELS: "mistral/a-model" }, "vendor is anthropic, openai, google"],
  [{ AI_SECOND_MODELS: "openai/a-model" }, "set OPENAI_API_KEY"],
])("a second look that cannot work stops the server: %o", (source, reason) => {
  expect(() => readSettings({ ...source, FEATURES: "ai-vendors" })).toThrow(reason);
});

test("emails that help people start need an address for their links and a sender", () => {
  const complete = {
    FEATURES: "guide-emails",
    APP_URL: "https://tessera.test",
    MAIL_FROM: "tessera@tessera.test",
  };
  expect(readSettings(complete).features).toEqual(["guide-emails"]);
  for (const missing of ["APP_URL", "MAIL_FROM"]) {
    expect(() => readSettings({ ...complete, [missing]: "" })).toThrow("APP_URL and MAIL_FROM");
  }
});

test("the links of the public pages keep their label and refuse what is not an address", () => {
  const read = (SITE_LINKS: string) => readSettings({ SITE_LINKS }).siteLinks;
  expect(read("Privacy=https://tessera.test/Privacy?a=b, Help=mailto:help@tessera.test")).toEqual([
    { label: "Privacy", url: "https://tessera.test/Privacy?a=b" },
    { label: "Help", url: "mailto:help@tessera.test" },
  ]);
  expect(read("")).toEqual([]);
  for (const wrong of ["Privacy", "=https://tessera.test", "Privacy=javascript:alert(1)"]) {
    expect(() => read(wrong)).toThrow("SITE_LINKS");
  }
});

test("the link to the status page must be a web address", () => {
  const read = (STATUS_URL?: string) => readSettings({ STATUS_URL }).statusUrl;
  expect(read("https://status.tessera.test/")).toBe("https://status.tessera.test");
  expect(read()).toBeUndefined();
  expect(() => read("javascript:alert(1)")).toThrow("STATUS_URL");
});

const BILLING = {
  FEATURES: "billing",
  APP_URL: "https://tessera.test",
  POLAR_ACCESS_TOKEN: "token",
  POLAR_WEBHOOK_SECRET: "secret",
  BILLING_PLANS: JSON.stringify([{ id: "free", name: "Free", words: 5, credits: 1, seats: 1 }]),
};

test("billing settings are read only when the feature is on", () => {
  expect(readSettings({ ...BILLING, FEATURES: "" }).billing).toBeNull();
  expect(readSettings({ ...BILLING, FEATURES: "", BILLING_PLANS: "{" }).billing).toBeNull();
  expect(readSettings(BILLING).billing).toMatchObject({
    plans: { free: { id: "free" }, packs: [] },
    polar: { url: "https://api.polar.sh", accessToken: "token", webhookSecret: "secret" },
  });
  const sandbox = { ...BILLING, POLAR_API_URL: "https://sandbox-api.polar.sh/" };
  expect(readSettings(sandbox).billing?.polar.url).toBe("https://sandbox-api.polar.sh");
});

test.each(["APP_URL", "POLAR_ACCESS_TOKEN", "POLAR_WEBHOOK_SECRET", "BILLING_PLANS"])(
  "billing without %s stops the server",
  (name) => {
    expect(() => readSettings({ ...BILLING, [name]: undefined })).toThrow(name);
  },
);
