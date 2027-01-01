import { expect, test } from "vitest";
import { networkOf } from "./client-network";

const from = (address: string) =>
  networkOf(new Headers({ "x-forwarded-for": address }), "x-forwarded-for");

test.each([
  ["203.0.113.7", "203.0.113.7"],
  ["::ffff:203.0.113.7", "203.0.113.7"],
  ["2001:db8:0:1:aaaa::1", "2001:db8:0:1::/64"],
  ["2001:0db8:0000:0001::2", "2001:db8:0:1::/64"],
  ["2001:db8::", "2001:db8:0:0::/64"],
  ["198.51.100.9, 203.0.113.7", "203.0.113.7"],
])("%s counts as %s", (address, network) => {
  expect(from(address)).toBe(network);
});

test.each(["127.0.0.1", "::1", ""])("%j is nobody in particular", (address) => {
  expect(from(address)).toBeNull();
});

test("an address is only read from the header the server was told to trust", () => {
  const headers = new Headers({ "x-forwarded-for": "203.0.113.7" });
  expect(networkOf(headers, undefined)).toBeNull();
  expect(networkOf(headers, "cf-connecting-ip")).toBeNull();
});
