import { afterEach, beforeEach, expect, test } from "vitest";
import { type StandIn, startStandIn } from "../../test/stand-in-server";
import { makeWorkspace, type Workspace } from "../../test/workspace";

const tmx = (text: string) =>
  `<tmx version="1.4"><header srclang="en"/><body><tu><tuv xml:lang="en"><seg>Pay</seg></tuv><tuv xml:lang="vi"><seg>${text}</seg></tuv></tu></body></tmx>`;

let server: StandIn;
let workspace: Workspace;
let env: Record<string, string>;

beforeEach(async () => {
  server = await startStandIn();
  workspace = await makeWorkspace();
  env = { TESSERA_API_KEY: server.key };
  await workspace.configure({ url: server.url });
});

afterEach(async () => {
  await server.close();
  await workspace.remove();
});

test("memory import sends a file and says what was left out", async () => {
  await workspace.write("old.tmx", tmx("Thanh toán").replace("</tu>", "</tu><tu></tu>"));
  const { code, out } = await workspace.tessera(["memory", "import", "old.tmx"], env);
  expect(code).toBe(0);
  expect(out).toContain("Added 1 translation of old.tmx to the memory.");
  expect(out).toContain("Left out: 1 no-source.");
  expect(server.memory[0]).toContain("Thanh toán");
});

test("memory export writes every part to its own file", async () => {
  server.memory = [tmx("một"), tmx("hai")];
  const { code } = await workspace.tessera(["memory", "export", "--out", "tm/all.tmx"], env);
  expect(code).toBe(0);
  expect(await workspace.read("tm/all.tmx")).toBe(tmx("một"));
  expect(await workspace.read("tm/all-2.tmx")).toBe(tmx("hai"));
});

test("memory without a known action, and a missing file, are explained", async () => {
  expect((await workspace.tessera(["memory"], env)).code).toBe(2);
  const missing = await workspace.tessera(["memory", "import", "nothing.tmx"], env);
  expect(missing.code).toBe(1);
  expect(missing.err).toContain("nothing.tmx does not exist");
});
