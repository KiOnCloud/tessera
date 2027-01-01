import { describe, expect, test } from "vitest";
import { OutboundFailure, type ReadOutbound } from "../outbound";
import { isDocumentAddress, readClientDocument } from "./client-document";

const address = "https://app.example.com/client.json";
const now = new Date("2026-03-01T09:00:00.000Z");
const details = {
  client_id: address,
  client_name: "Helper",
  redirect_uris: ["https://app.example.com/callback"],
};
const answering =
  (text: string | null, status = 200): ReadOutbound =>
  async () => ({ status, text });
const reading = (given: object) =>
  readClientDocument(answering(JSON.stringify(given)), address, now);

test("only an https address with a path of its own names a document", () => {
  expect(isDocumentAddress(address)).toBe(true);
  for (const other of [
    "https://app.example.com/",
    "http://app.example.com/client.json",
    "https://user@app.example.com/client.json",
    "https://app.example.com/client.json#a",
    "https://app.example.com/a/../client.json",
    "6b2f0a0e-0000-4000-8000-000000000000",
  ]) {
    expect(isDocumentAddress(other)).toBe(false);
  }
});

describe("the document of an app", () => {
  test("gives its name and its addresses", async () => {
    expect(await reading(details)).toEqual({
      id: address,
      kind: "document",
      name: "Helper",
      redirectUris: ["https://app.example.com/callback"],
      secretHash: null,
      checkedAt: now,
    });
  });

  test("an app without a name, or with characters nobody sees, is shown by its host", async () => {
    const named = async (client_name: unknown) => (await reading({ ...details, client_name })).name;
    expect(await named(undefined)).toBe("app.example.com");
    expect(await named("\u202e\u200b")).toBe("app.example.com");
    expect(await named("Hel\u202eper")).toBe("Helper");
    expect(await named("x".repeat(200))).toHaveLength(80);
  });

  test("is refused when it is about another app, asks for a secret or has no usable address", async () => {
    await expect(reading({ ...details, client_id: `${address}?a` })).rejects.toThrow(
      "names another client_id",
    );
    await expect(
      reading({ ...details, token_endpoint_auth_method: "client_secret_post" }),
    ).rejects.toThrow("not none");
    await expect(reading({ ...details, redirect_uris: [] })).rejects.toThrow("redirect_uris");
    await expect(
      reading({ ...details, redirect_uris: [...details.redirect_uris, "javascript:1"] }),
    ).rejects.toThrow("redirect_uris");
  });

  test("is refused when it cannot be read", async () => {
    const failing: ReadOutbound = () => Promise.reject(new OutboundFailure("private-address"));
    for (const readPage of [failing, answering("{}", 404), answering(null), answering("<html>")]) {
      await expect(readClientDocument(readPage, address, now)).rejects.toMatchObject({
        error: "invalid_client",
      });
    }
  });
});
