import { expect, test } from "vitest";
import { describeUsage, limitMessage, usageMonth } from "./usage";

const none = { tiles: 0, inputTokens: 0, outputTokens: 0 };

test("usage is counted per calendar month in UTC", () => {
  expect(usageMonth(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12");
  expect(usageMonth(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01");
});

test("AI drafting is available only when the server has a key, and the key is not in the status", () => {
  const settings = { apiKey: "secret-key", model: "claude-sonnet-5-6", monthlyTileLimit: null };
  const status = describeUsage(settings, "2026-12", none);
  expect(status).toMatchObject({ available: true, limit: null, limitReached: false });
  expect(JSON.stringify(status)).not.toContain("secret-key");
  expect(describeUsage({ ...settings, apiKey: undefined }, "2026-12", none).available).toBe(false);
});

test("the limit is reached at the limit, not one past it", () => {
  const settings = { apiKey: "k", model: "m", monthlyTileLimit: 5 };
  expect(describeUsage(settings, "2026-12", { ...none, tiles: 4 }).limitReached).toBe(false);
  expect(describeUsage(settings, "2026-12", { ...none, tiles: 5 }).limitReached).toBe(true);
  expect(describeUsage({ ...settings, monthlyTileLimit: 0 }, "2026-12", none).limitReached).toBe(
    true,
  );
});

test("the limit message says the number and when the count starts again", () => {
  expect(limitMessage(2000)).toBe(
    "This workspace has used all 2000 AI drafts for this month. The count starts again on the 1st.",
  );
});
