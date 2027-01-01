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
