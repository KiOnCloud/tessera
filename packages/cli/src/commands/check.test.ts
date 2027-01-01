import type { CheckFinding } from "@tessera/core/api";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type StandIn, startStandIn } from "../../test/stand-in-server";
import { makeWorkspace, type Workspace } from "../../test/workspace";

const warning: CheckFinding = {
  keyId: "1",
  namespace: "default",
  key: "cart.title",
  lang: "vi",
  text: "Giỏ  hàng",
  status: "approved",
  check: "spacing",
  level: "warn",
  message: "Two spaces in a row.",
  detail: "double space",
  fixable: true,
};
const error: CheckFinding = {
  ...warning,
  keyId: "2",
  key: "home.title",
  check: "broken-tags",
  level: "error",
  message: "<b> is not closed.",
  fixable: false,
};

let server: StandIn;
let workspace: Workspace;

const check = (...options: string[]) =>
  workspace.tessera(["check", ...options], { TESSERA_API_KEY: server.key });

beforeEach(async () => {
  server = await startStandIn();
  workspace = await makeWorkspace();
  await workspace.configure({ url: server.url });
});

afterEach(async () => {
  await server.close();
  await workspace.remove();
});

test("check reads every page, lists the findings and fails on an error", async () => {
  server.checks = [
    { findings: [warning], checked: 2, nextCursor: "1" },
    { findings: [error], checked: 1, nextCursor: null },
  ];
  const { code, out } = await check();
  expect(code).toBe(1);
  expect(out).toContain("warning  cart.title  Two spaces in a row. [spacing]");
  expect(out).toContain("error    home.title  <b> is not closed. [broken-tags]");
  expect(out).toContain("1 error and 1 warning in 3 translations.");
  expect((await check("--fail-on", "never")).code).toBe(0);
});

test("warnings fail only when asked, and an unknown level is a usage error", async () => {
  server.checks = [{ findings: [warning], checked: 1, nextCursor: null }];
  expect((await check()).code).toBe(0);
  expect((await check("--fail-on", "warning")).code).toBe(1);
  expect((await check("--fail-on", "sometimes")).code).toBe(2);
  server.checks = [];
  expect((await check("--fail-on", "warning")).code).toBe(0);
});

test("check --spelling says how many translations AI would read, and reads none", async () => {
  server.unread = 3;
  const { code, err } = await check("--spelling", "--lang", "vi");
  expect(code).toBe(0);
  expect(err).toContain("AI has not read 3 translations for spelling and grammar.");
  expect(err).toContain("Add --yes to read them.");
  expect(server.reads).toEqual([{ languages: ["vi"], dryRun: true }]);
});

test("check --spelling --yes reads them part by part, then lists what the checks found", async () => {
  server.unread = 3;
  server.checks = [{ findings: [warning], checked: 3, nextCursor: null }];
  const { code, out, err } = await check("--spelling", "--yes");
  expect(code).toBe(0);
  expect(err).toContain("Read 2 of 3 translations.");
  expect(err).toContain("Read 3 of 3 translations.");
  expect(out).toContain("0 errors and 1 warning in 3 translations.");
  expect(server.reads).toEqual([{ dryRun: true }, { skip: 0 }, { skip: 0 }]);
});

test("check --spelling says so when there is nothing new to read", async () => {
  expect((await check("--spelling", "--yes")).err).toContain(
    "AI has read every translation since it last changed.",
  );
  expect(server.reads).toHaveLength(1);
});

test("check --yes needs --spelling", async () => {
  const { code, err } = await check("--yes");
  expect(code).not.toBe(0);
  expect(err).toContain("--yes goes with --spelling.");
});
