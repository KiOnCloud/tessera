export type Reach = "public" | "private" | "link-local";

type Range = readonly [base: string, prefix: number, reach: Reach];

const IPV4_RANGES: readonly Range[] = [
  ["0.0.0.0", 8, "private"],
  ["10.0.0.0", 8, "private"],
  ["100.64.0.0", 10, "private"],
  ["127.0.0.0", 8, "private"],
  ["169.254.0.0", 16, "link-local"],
  ["172.16.0.0", 12, "private"],
  ["192.0.0.0", 24, "private"],
  ["192.0.2.0", 24, "private"],
  ["192.88.99.0", 24, "private"],
  ["192.168.0.0", 16, "private"],
  ["198.18.0.0", 15, "private"],
  ["198.51.100.0", 24, "private"],
  ["203.0.113.0", 24, "private"],
  ["224.0.0.0", 3, "private"],
];

const IPV6_RANGES: readonly Range[] = [
  ["fe80::", 10, "link-local"],
  ["2001::", 23, "private"],
  ["2001:db8::", 32, "private"],
  ["3fff::", 20, "private"],
  ["2000::", 3, "public"],
];

const IPV6_AROUND_IPV4: readonly { base: string; prefix: number; bitsAfter: number }[] = [
  { base: "::", prefix: 96, bitsAfter: 0 },
  { base: "::ffff:0:0", prefix: 96, bitsAfter: 0 },
  { base: "64:ff9b::", prefix: 96, bitsAfter: 0 },
  { base: "2002::", prefix: 16, bitsAfter: 80 },
];

const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/;

const ipv4Number = (text: string) =>
  text.split(".").reduce((total, part) => total * 256n + BigInt(part), 0n);

function ipv6Number(text: string): bigint {
  const groupsOf = (half: string) =>
    half === ""
      ? []
      : half.split(":").flatMap((group) => {
          if (!IPV4.test(group)) return [BigInt(`0x${group}`)];
          const value = ipv4Number(group);
          return [value >> 16n, value & 0xffffn];
        });
  const [left = [], right = []] = text.split("::").map(groupsOf);
  const middle = Array<bigint>(Math.max(0, 8 - left.length - right.length)).fill(0n);
  return [...left, ...middle, ...right].reduce((total, group) => total * 65536n + group, 0n);
}

const startsAlike = (a: bigint, b: bigint, prefix: number, bits: number) =>
  a >> BigInt(bits - prefix) === b >> BigInt(bits - prefix);

const reachOfIpv4 = (address: bigint): Reach =>
  IPV4_RANGES.find(([base, prefix]) => startsAlike(address, ipv4Number(base), prefix, 32))?.[2] ??
  "public";

function reachOfIpv6(address: bigint): Reach {
  const around = IPV6_AROUND_IPV4.find(({ base, prefix }) =>
    startsAlike(address, ipv6Number(base), prefix, 128),
  );
  if (around !== undefined) {
    return reachOfIpv4((address >> BigInt(around.bitsAfter)) & 0xffffffffn);
  }
  const range = IPV6_RANGES.find(([base, prefix]) =>
    startsAlike(address, ipv6Number(base), prefix, 128),
  );
  return range?.[2] ?? "private";
}

export function reachOfAddress(address: string): Reach {
  if (IPV4.test(address)) return reachOfIpv4(ipv4Number(address));
  const [withoutZone = ""] = address.split("%");
  return reachOfIpv6(ipv6Number(withoutZone));
}

const isAddress = (host: string) => IPV4.test(host) || host.includes(":");

export function hostOf(url: URL): string {
  const host = url.hostname.toLowerCase();
  if (host.startsWith("[")) return host.slice(1, -1);
  return host.endsWith(".") ? host.slice(0, -1) : host;
}

export function reachOfHost(host: string): Reach {
  if (host === "localhost" || host.endsWith(".localhost")) return "private";
  return isAddress(host) ? reachOfAddress(host) : "public";
}
