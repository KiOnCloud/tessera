import { expect, test } from "vitest";
import { describeUsage, usageMonth } from "./usage";

const none = { tiles: 0, inputTokens: 0, outputTokens: 0 };
const plain = { models: [], allowed: false };

test("usage is counted per calendar month in UTC", () => {
  expect(usageMonth(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12");
  expect(usageMonth(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01");
});

test("AI drafting is available only when the server has a key, and the key is not in the status", () => {
  const settings = {
    apiKey: "secret-key",
    model: "claude-sonnet-5-6",
    monthlyTileLimit: null,
    secondReaders: [],
  };
  const status = describeUsage(settings, "2026-12", none, plain);
  expect(status).toMatchObject({ available: true, limit: null, limitReached: false });
  expect(JSON.stringify(status)).not.toContain("secret-key");
  expect(describeUsage({ ...settings, apiKey: undefined }, "2026-12", none, plain).available).toBe(
    false,
  );
});

test("the limit is reached at the limit, not one past it", () => {
  const settings = { apiKey: "k", model: "m", monthlyTileLimit: 5, secondReaders: [] };
  expect(describeUsage(settings, "2026-12", { ...none, tiles: 4 }, plain).limitReached).toBe(false);
  expect(describeUsage(settings, "2026-12", { ...none, tiles: 5 }, plain).limitReached).toBe(true);
  expect(
    describeUsage({ ...settings, monthlyTileLimit: 0 }, "2026-12", none, plain).limitReached,
  ).toBe(true);
});

test("the status names the companies and models of a second look, without their keys", () => {
  const reader = { vendor: "openai" as const, baseUrl: undefined, apiKey: "secret-key" };
  const settings = {
    apiKey: "k",
    model: "m",
    monthlyTileLimit: null,
    secondReaders: [
      { ...reader, model: "one" },
      { ...reader, model: "two" },
    ],
  };
  const status = describeUsage(settings, "2026-12", none, { models: [], allowed: true });
  expect(status.secondLook).toEqual({
    companies: ["OpenAI"],
    models: ["one", "two"],
    allowed: true,
  });
  expect(JSON.stringify(status)).not.toContain("secret-key");
  expect(describeUsage({ ...settings, secondReaders: [] }, "2026-12", none, plain).secondLook).toBe(
    null,
  );
});
