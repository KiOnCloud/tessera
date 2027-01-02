import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type StandIn, startStandIn } from "../../test/stand-in-server";
import { makeWorkspace, type Workspace } from "../../test/workspace";

const DOT =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

let server: StandIn;
let workspace: Workspace;

const tessera = (...options: string[]) =>
  workspace.tessera(options, { TESSERA_API_KEY: server.key });

beforeEach(async () => {
  server = await startStandIn();
  server.keys.set("cart.pay", "Pay");
  workspace = await makeWorkspace();
  await workspace.configure({ url: server.url });
  await workspace.write("shots/pay page.png", Buffer.from(DOT, "base64"));
  await workspace.write("notes.png", "not a picture");
});

afterEach(async () => {
  await server.close();
  await workspace.remove();
});

test("shot sends the picture as it is, and shots lists it with what AI read", async () => {
  const added = await tessera("shot", "cart.pay", join("shots", "pay page.png"));

  expect(added).toMatchObject({
    code: 0,
    out: "Added to cart.pay: s1  pay page.png  1 × 1, 1 KB",
  });
  expect(server.requests.at(-1)).toMatchObject({
    method: "POST",
    path: "/api/v1/projects/demo/keys/id-of-cart.pay/screenshots?filename=pay+page.png",
    body: { type: "image/png", size: Buffer.from(DOT, "base64").byteLength },
  });
  const [stored] = server.screenshots;
  server.screenshots = stored === undefined ? [] : [{ ...stored, description: "A button." }];
  expect((await tessera("shots", "cart.pay")).out.split("\n")).toEqual([
    "s1  pay page.png  1 × 1, 1 KB",
    "  A button.",
  ]);
});

test("a file that is no picture, a missing file and an unknown key send no picture", async () => {
  expect(await tessera("shot", "cart.pay", "notes.png")).toMatchObject({
    code: 1,
    err: "error: notes.png is not a PNG, JPEG, WebP or GIF picture.",
  });
  expect((await tessera("shot", "cart.pay", "gone.png")).err).toContain("does not exist");
  expect((await tessera("shot", "cart.buy", join("shots", "pay page.png"))).err).toBe(
    "error: There is no key cart.buy in this project.",
  );
  expect(server.requests.every(({ method }) => method === "GET")).toBe(true);
});

test("both say what is missing", async () => {
  expect((await tessera("shot", "cart.pay")).code).toBe(2);
  expect((await tessera("shots")).code).toBe(2);
  expect((await tessera("shots", "cart.pay")).out).toBe("cart.pay has no screenshot.");
});
