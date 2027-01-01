import type { ApiPublication } from "@tessera/core/api";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type StandIn, startStandIn } from "../../test/stand-in-server";
import { makeWorkspace, type Workspace } from "../../test/workspace";

const publicationOf = (name: string): ApiPublication => ({
  id: `id-of-${name}`,
  name,
  url: `https://tessera.test/live/${name}`,
  format: "json-flat",
  languages: null,
  namespaces: null,
  tags: null,
  onlyApproved: true,
  automatic: true,
  liveVersion: 2,
  latestVersion: 2,
  waiting: true,
  publishedAt: "2026-03-01T09:00:00.000Z",
  texts: 1,
  files: [{ path: "en.json", url: "", lang: "en", namespace: "default", size: 10 }],
  leftOut: { total: 0, items: [] },
  problem: null,
});

let server: StandIn;
let workspace: Workspace;

const tessera = (...options: string[]) =>
  workspace.tessera(options, { TESSERA_API_KEY: server.key });

beforeEach(async () => {
  server = await startStandIn();
  server.publications = [publicationOf("web"), publicationOf("phone")];
  workspace = await makeWorkspace();
  await workspace.configure({ url: server.url });
});

afterEach(async () => {
  await server.close();
  await workspace.remove();
});

test("publish puts every address up to date, or the one that is named", async () => {
  expect((await tessera("publish", "list")).out.split("\n")).toEqual([
    "web  version 2, 1 text in 1 file, changes wait",
    "  https://tessera.test/live/web",
    "phone  version 2, 1 text in 1 file, changes wait",
    "  https://tessera.test/live/phone",
  ]);
  expect((await tessera("publish", "--name", "web")).out.split("\n")[0]).toBe(
    "web  version 3, 1 text in 1 file, up to date",
  );
  expect((await tessera("publish")).out).toContain("phone  version 3");
  expect(server.publications.map(({ liveVersion }) => liveVersion)).toEqual([4, 3]);
});

test("an earlier version comes back, and says that changes wait", async () => {
  expect((await tessera("publish", "versions", "--name", "web")).out.split("\n")).toEqual([
    "2  2026-03-01T09:00:00.000Z  1 text  by automatic  live",
    "1  2026-03-01T09:00:00.000Z  1 text  by automatic",
  ]);
  expect((await tessera("publish", "back", "1", "--name", "web")).out.split("\n")).toEqual([
    "web  version 1, 1 text in 1 file, an earlier version, changes wait",
    "It stays until someone publishes again.",
  ]);
});

test("a project without an address, an unknown name and a doubtful one are explained", async () => {
  expect((await tessera("publish", "versions")).err).toContain("Say which with --name.");
  expect((await tessera("publish", "--name", "tv")).err).toBe(
    'error: There is no published address "tv". There is: web, phone.',
  );
  server.publications = [];
  expect((await tessera("publish")).err).toContain("no published address");
  expect((await tessera("publish", "back")).code).toBe(2);
  expect((await tessera("publish", "everything")).code).toBe(2);
});
