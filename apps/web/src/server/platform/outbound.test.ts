import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, test } from "vitest";
import { reachOfAddress } from "../network-reach";
import { readOutboundUrl } from "../outbound";
import { createNodeOutbound, createNodeReader } from "./outbound-node";

const message = { headers: { "x-test": "yes" }, body: '{"a":"é"}' };
const closing: (() => void)[] = [];

afterEach(() => {
  for (const close of closing.splice(0)) close();
});

type Seen = { method?: string; host?: string; test?: unknown; body: string };

async function receiver(status: number, headers: Record<string, string> = {}) {
  const seen: Seen[] = [];
  const server = createServer((request, response) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (part: string) => {
      body += part;
    });
    request.on("end", () => {
      const { method, headers: given } = request;
      seen.push({ method, host: given.host, test: given["x-test"], body });
      response.writeHead(status, headers).end("x".repeat(100_000));
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  closing.push(() => server.close());
  return { seen, port: (server.address() as AddressInfo).port };
}

describe("where an address leads", () => {
  test.each([
    "127.0.0.1",
    "127.8.9.10",
    "0.0.0.0",
    "10.1.2.3",
    "100.64.0.1",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "198.18.0.1",
    "224.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "::ffff:10.0.0.1",
    "::ffff:7f00:1",
    "64:ff9b::a00:1",
    "2002:a00:1::",
    "fc00::1",
    "fd12:3456::1",
    "ff02::1",
    "2001:db8::1",
  ])("%s is private", (address) => {
    expect(reachOfAddress(address)).toBe("private");
  });

  test.each(["169.254.169.254", "::ffff:169.254.169.254", "fe80::1", "fe80::1%eth0"])(
    "%s is link-local",
    (address) => {
      expect(reachOfAddress(address)).toBe("link-local");
    },
  );

  test.each([
    "1.1.1.1",
    "172.15.0.1",
    "172.32.0.1",
    "192.167.1.1",
    "100.128.0.1",
    "2606:4700::1111",
    "::ffff:8.8.8.8",
  ])("%s is public", (address) => {
    expect(reachOfAddress(address)).toBe("public");
  });
});

describe("the address of a webhook", () => {
  test("a public https address is kept without its fragment", () => {
    expect(readOutboundUrl(" https://Example.com/hooks?a=1#part ", [])).toBe(
      "https://example.com/hooks?a=1",
    );
  });

  test.each([
    ["example.com/hooks", /full address/],
    ["ftp://example.com/hooks", /full address/],
    ["http://example.com/hooks", /https/],
    ["https://someone:word@example.com/", /user name/],
    ["https://localhost/hooks", /private network/],
    ["https://localhost./hooks", /private network/],
    ["https://app.localhost/hooks", /private network/],
    ["https://127.0.0.1/hooks", /private network/],
    ["https://2130706433/hooks", /private network/],
    ["https://0x7f.1/hooks", /private network/],
    ["https://[::1]/hooks", /private network/],
    ["https://[::ffff:127.0.0.1]/hooks", /private network/],
    ["https://169.254.169.254/latest/meta-data", /never sends there/],
    [`https://example.com/${"a".repeat(1000)}`, /1,000 characters/],
  ])("%s is refused", (url, reason) => {
    expect(() => readOutboundUrl(url, [])).toThrow(reason);
  });

  test("an operator can allow one private host, over http as well, but never a link-local one", () => {
    expect(readOutboundUrl("http://127.0.0.1:4000/", ["127.0.0.1"])).toBe("http://127.0.0.1:4000/");
    expect(() => readOutboundUrl("http://10.0.0.1/", ["127.0.0.1"])).toThrow(/private network/);
    expect(() => readOutboundUrl("http://169.254.169.254/", ["169.254.169.254"])).toThrow(
      /never sends there/,
    );
  });
});

describe("sending from Node", () => {
  test("the message arrives at the address that was checked, under the host name asked for", async () => {
    const { seen, port } = await receiver(204);
    const send = createNodeOutbound(["hooks.test"], async () => [
      { address: "127.0.0.1", family: 4 },
    ]);

    expect(await send(`http://hooks.test:${port}/in`, message)).toEqual({ status: 204 });
    expect(seen).toEqual([
      { method: "POST", host: `hooks.test:${port}`, test: "yes", body: message.body },
    ]);
  });

  test.each(["169.254.169.254", "127.0.0.1", "::1", "10.0.0.8", "::ffff:127.0.0.1"])(
    "a public name that resolves to %s is refused before anything is sent",
    async (address) => {
      const { seen, port } = await receiver(200);
      const send = createNodeOutbound([], async () => [
        { address: "1.1.1.1", family: 4 },
        { address, family: address.includes(":") ? 6 : 4 },
      ]);

      await expect(send(`http://hooks.test:${port}/`, message)).rejects.toMatchObject({
        problem: "private-address",
      });
      expect(seen).toEqual([]);
    },
  );

  test("an address typed as a number is refused without asking for a name", async () => {
    const send = createNodeOutbound([], () => {
      throw new Error("looked up");
    });
    await expect(send("https://127.0.0.1/", message)).rejects.toMatchObject({
      problem: "private-address",
    });
  });

  test("a redirect is an answer, not a way to somewhere else", async () => {
    const elsewhere = await receiver(200);
    const { port } = await receiver(302, { location: `http://127.0.0.1:${elsewhere.port}/` });
    const send = createNodeOutbound(["127.0.0.1"]);

    expect(await send(`http://127.0.0.1:${port}/`, message)).toEqual({ status: 302 });
    expect(elsewhere.seen).toEqual([]);
  });

  test("a closed port and an unknown name are unreachable", async () => {
    const { port } = await receiver(200);
    for (const close of closing.splice(0)) close();
    await expect(
      createNodeOutbound(["127.0.0.1"])(`http://127.0.0.1:${port}/`, message),
    ).rejects.toMatchObject({ problem: "unreachable" });
    const nobody = createNodeOutbound([], () => Promise.reject(new Error("ENOTFOUND")));
    await expect(nobody("https://hooks.test/", message)).rejects.toMatchObject({
      problem: "unreachable",
    });
  });
});

describe("reading a page of someone else", () => {
  const reading = { headers: { accept: "application/json" }, mostBytes: 200_000 };
  const here = (port: number) => `http://127.0.0.1:${port}/client.json`;

  test("gives the status and the text, asked for with GET", async () => {
    const { seen, port } = await receiver(200);

    const page = await createNodeReader(["127.0.0.1"])(here(port), reading);

    expect(page).toEqual({ status: 200, text: "x".repeat(100_000) });
    expect(seen).toMatchObject([{ method: "GET", body: "" }]);
  });

  test("stops at the limit and follows no redirect", async () => {
    const { port } = await receiver(200);
    const moved = await receiver(302, { location: here(port) });
    const read = createNodeReader(["127.0.0.1"]);

    expect(await read(here(port), { ...reading, mostBytes: 5000 })).toEqual({
      status: 200,
      text: null,
    });
    expect((await read(here(moved.port), reading)).status).toBe(302);
  });

  test("never reaches into the network of the server", async () => {
    const { seen, port } = await receiver(200);
    const inside = async () => [{ address: "10.0.0.5", family: 4 }];

    await expect(createNodeReader([])(here(port), reading)).rejects.toMatchObject({
      problem: "private-address",
    });
    await expect(
      createNodeReader([], inside)("https://app.example.com/c.json", reading),
    ).rejects.toMatchObject({ problem: "private-address" });
    expect(seen).toEqual([]);
  });
});
