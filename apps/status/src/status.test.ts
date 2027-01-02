import { applyD1Migrations, reset } from "cloudflare:test";
import { env as bindings } from "cloudflare:workers";
import { beforeEach, expect, test, vi } from "vitest";
import { runChecks, type StatusEnv } from "./checks";
import { factsOf, shareOfGood } from "./facts";
import { daysText, lengthOf, nowOf, outageText, shareText } from "./page";
import { respond } from "./respond";
import { dayOf, readRecords } from "./store";

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const START = Date.parse("2027-03-10T09:30:00Z");
const QUICK = { patienceMs: 50, pauseMs: 1 };

const settingsWith = (changes: Partial<StatusEnv> = {}): StatusEnv =>
  Object.assign(
    {
      DB: bindings.DB,
      TARGET: "https://tessera.test",
      LIVE_ADDRESS: "",
      CONTACT: "help@tessera.test",
    },
    changes,
  );

type Answer = Response | "nothing";
const working: Record<string, () => Answer> = {
  "/sign-in": () => new Response("<title>Tessera</title>"),
  "/api/v1/openapi.json": () => new Response("{}"),
  "/mcp": () => new Response("", { status: 401 }),
  "/api/health": () => Response.json({ ok: true }),
};
const asked: Request[] = [];

function serve(changes: Record<string, () => Answer> = {}): void {
  const answers = { ...working, ...changes };
  vi.stubGlobal("fetch", async (input: URL, init: RequestInit) => {
    const request = new Request(input, init);
    asked.push(request);
    const answer = answers[new URL(request.url).pathname]?.() ?? new Response("", { status: 404 });
    return answer === "nothing" ? new Promise(() => {}) : answer;
  });
}

const run = (at: number, settings = settingsWith()) => runChecks(settings, at, QUICK);
const seconds = (at: number) => at / 1000;
const rowsOf = (now: number) => readRecords(bindings.DB, Math.floor(seconds(now)));
const failing = () => new Response("", { status: 500 });

async function read(path: string, now: number, settings = settingsWith()) {
  const request = new Request(`https://status.test${path}`);
  const response = await respond(request, settings, "body{}", now);
  return { response, text: await response.text() };
}

beforeEach(async () => {
  await reset();
  await applyD1Migrations(bindings.DB, bindings.TEST_MIGRATIONS);
  asked.length = 0;
  serve();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

test("a run asks the app from outside, says who asks and sends no credentials", async () => {
  await run(START);
  expect(asked.map(({ method, url }) => `${method} ${new URL(url).pathname}`).sort()).toEqual([
    "GET /api/health",
    "GET /api/v1/openapi.json",
    "GET /sign-in",
    "POST /mcp",
  ]);
  for (const { headers } of asked) {
    expect(headers.get("user-agent")).toBe("tessera-status");
    expect(headers.has("authorization") || headers.has("cookie")).toBe(false);
  }
});

test.each([
  ["website", "/sign-in", failing],
  ["website", "/sign-in", () => new Response("<title>Parked</title>")],
  ["website", "/sign-in", () => new Response("", { status: 302 })],
  ["website", "/sign-in", () => "nothing" as const],
  ["api", "/api/v1/openapi.json", failing],
  ["api", "/mcp", () => new Response("{}")],
  ["database", "/api/health", () => Response.json({ ok: false })],
  ["database", "/api/health", () => new Response("not json")],
])("%s is down when its own check of %s fails", async (service, path, answer) => {
  serve({ [path]: answer });
  await run(START);
  const { outages } = await rowsOf(START);
  expect(outages).toEqual([{ service, startedAt: seconds(START), endedAt: null }]);
});

test("one failure that is gone at the second try is no outage, nor is being asked too often", async () => {
  let isFirst = true;
  serve({
    "/api/health": () => {
      const answer = isFirst ? failing() : Response.json({ ok: true });
      isFirst = false;
      return answer;
    },
    "/sign-in": () => new Response("", { status: 429 }),
  });
  await run(START);
  const { days, outages } = await rowsOf(START);
  expect(isFirst).toBe(false);
  expect(outages).toEqual([]);
  expect(days.map(({ failed }) => failed)).toEqual([0, 0, 0]);
});

test("an outage begins at the first failed check and ends at the first good one", async () => {
  await run(START);
  serve({ "/api/health": failing });
  await run(START + MINUTE);
  await run(START + 2 * MINUTE);
  const startedAt = seconds(START + MINUTE);
  expect((await rowsOf(START)).outages).toEqual([
    { service: "database", startedAt, endedAt: null },
  ]);
  serve();
  await run(START + 3 * MINUTE);
  await run(START + 4 * MINUTE);
  const { days, outages } = await rowsOf(START);
  expect(outages).toEqual([
    { service: "database", startedAt, endedAt: seconds(START + 3 * MINUTE) },
  ]);
  expect(days.find(({ service }) => service === "database")).toMatchObject({
    checks: 5,
    failed: 2,
  });
});

test("a minute counts once, and a run that ends late changes nothing that a later one found", async () => {
  await run(START);
  serve({ "/api/health": failing });
  await run(START + 20_000);
  await run(START - MINUTE);
  const { days, outages } = await rowsOf(START);
  expect(outages).toEqual([]);
  expect(days.map(({ checks, failed }) => [checks, failed])).toEqual([
    [1, 0],
    [1, 0],
    [1, 0],
  ]);
});

test("a late run from before midnight begins no outage after it", async () => {
  const midnight = Date.parse("2027-03-11T00:00:00Z");
  await run(midnight);
  serve({ "/api/health": failing });
  await run(midnight - MINUTE);
  expect((await rowsOf(midnight)).outages).toEqual([]);
});

test("published texts are checked only when the operator names an address", async () => {
  serve({ "/live/abc/vi.json": failing });
  await run(START, settingsWith({ LIVE_ADDRESS: "/live/abc/vi.json" }));
  expect((await rowsOf(START)).outages.map(({ service }) => service)).toEqual(["live"]);
  await run(START + MINUTE);
  const { text } = await read("/status.json", START + MINUTE);
  expect(JSON.parse(text).status).toBe("good");
});

test("days and outages are kept for 90 days", async () => {
  serve({ "/api/health": failing });
  await run(START - 120 * DAY);
  serve();
  await run(START - 119 * DAY);
  serve({ "/api/health": failing });
  await run(START - 20 * DAY);
  await run(START);
  const all = await bindings.DB.prepare("SELECT DISTINCT day FROM day ORDER BY day").all();
  expect(all.results.map(({ day }) => day)).toEqual([
    dayOf(seconds(START - 20 * DAY)),
    dayOf(seconds(START)),
  ]);
  const left = await bindings.DB.prepare("SELECT started_at FROM outage").all();
  expect(left.results).toEqual([{ started_at: seconds(START - 20 * DAY) }]);
});

test("the page and status.json tell the same, in both languages", async () => {
  expect((await read("/", START)).text).toContain("No checks yet");
  serve({ "/api/health": failing });
  await run(START);
  const english = await read("/", START + 30_000);
  expect(english.text).toContain("<h1>Down right now: Database</h1>");
  expect(english.text).toContain("Checked 30 seconds ago");
  expect(english.text).toContain("Since 10 March, 09:30 UTC");
  const vietnamese = await read("/vi", START + 30_000);
  expect(vietnamese.text).toContain("<h1>Đang ngừng: Cơ sở dữ liệu</h1>");
  const { response, text } = await read("/status.json", START + 30_000);
  expect(response.headers.get("access-control-allow-origin")).toBe("*");
  expect(JSON.parse(text)).toMatchObject({
    status: "down",
    checkedAt: "2027-03-10T09:30:00Z",
    outages: [{ service: "database", startedAt: "2027-03-10T09:30:00Z", endedAt: null }],
  });
  expect((await read("/", START + 10 * MINUTE)).text).toContain("<h1>Checks are late</h1>");
});

test("without its database the page still opens and says so", async () => {
  await reset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  const page = await read("/", START);
  expect(page.response.status).toBe(200);
  expect(page.text).toContain("No figures right now");
  const json = await read("/status.json", START);
  expect(json.response.status).toBe(503);
  expect(JSON.parse(json.text).status).toBe("unknown");
});

test("only its own addresses answer, to readers only, and settings are escaped", async () => {
  expect((await read("/other", START)).response.status).toBe(404);
  const post = new Request("https://status.test/", { method: "POST" });
  expect((await respond(post, settingsWith(), "")).status).toBe(405);
  const evil = settingsWith({ CONTACT: '"><script>alert(1)</script>' });
  const { response, text } = await read("/", START, evil);
  expect(text).not.toContain("<script>alert");
  expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
});

test("a share of 100% means that nothing failed", () => {
  expect(shareText("en", shareOfGood(129_600, 1))).toBe("99.99%");
  expect(shareText("en", shareOfGood(10, 0))).toBe("100%");
  expect(shareText("vi", shareOfGood(129_600, 1))).toBe("99,99%");
  expect(shareText("en", shareOfGood(0, 0))).toBe("No data");
});

test("lengths name their two largest units", () => {
  expect(lengthOf("en", 0)).toBe("1 second");
  expect(lengthOf("en", 60)).toBe("1 minute");
  expect(lengthOf("en", 2 * 3600 + 5 * 60)).toBe("2 hours 5 minutes");
  expect(lengthOf("en", 3 * 86_400 + 3600 + 60)).toBe("3 days 1 hour");
  expect(lengthOf("vi", 86_400)).toBe("1 ngày");
});

test("days and past outages are told in words", () => {
  const at = seconds(START);
  const rowOf = (service: string, failed: number) => ({
    day: dayOf(at),
    service,
    checks: 10,
    failed,
    checkedAt: at,
  });
  const facts = factsOf({ days: [rowOf("api", 1)], outages: [] }, at, ["website", "api"]);
  expect(facts.services.map((service) => daysText("en", service))).toEqual([
    "No checks yet",
    "Checks failed on 10 March (90.00%)",
  ]);
  const down = { service: "website" as const, startedAt: at, endedAt: at + 86_400 };
  expect(outageText("en", down, at)).toEqual({
    title: "Website: down for 1 day",
    when: "10 March, 09:30 to 11 March, 09:30 UTC",
  });
  const open = { days: [rowOf("website", 10)], outages: [{ ...down, endedAt: null }] };
  expect(nowOf("en", factsOf(open, at, ["website"]), at).title).toBe("Everything is down");
});
