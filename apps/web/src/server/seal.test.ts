import { expect, test } from "vitest";
import { createSealer } from "./seal";

test("what is sealed opens with the same secret and purpose only", async () => {
  const sealer = createSealer("first secret", "webhook");
  const sealed = await sealer.seal("whsec_abc");

  expect(sealed).not.toContain("whsec");
  expect(await sealer.seal("whsec_abc")).not.toBe(sealed);
  expect(await sealer.open(sealed)).toBe("whsec_abc");
  expect(await createSealer("second secret", "webhook").open(sealed)).toBeNull();
  expect(await createSealer("first secret", "other").open(sealed)).toBeNull();
  expect(await sealer.open("2.a.b")).toBeNull();
  expect(await sealer.open("")).toBeNull();
});

test("sealing without a secret fails loudly", async () => {
  await expect(createSealer(undefined, "webhook").seal("x")).rejects.toThrow("BETTER_AUTH_SECRET");
});
