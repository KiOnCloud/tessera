const MAX_ADDRESS_LENGTH = 500;
const NEVER = new Set([
  "javascript:",
  "data:",
  "file:",
  "vbscript:",
  "about:",
  "blob:",
  "filesystem:",
  "ws:",
  "wss:",
  "ftp:",
]);
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

const parsed = (address: string) => (URL.canParse(address) ? new URL(address) : null);

export function readRedirectAddress(given: unknown): string | null {
  if (typeof given !== "string" || given.length > MAX_ADDRESS_LENGTH) return null;
  const url = parsed(given);
  if (url === null || url.hash !== "" || given.includes("#") || NEVER.has(url.protocol))
    return null;
  if (url.username !== "" || url.password !== "") return null;
  if (url.protocol === "http:" && !LOOPBACK.has(url.hostname)) return null;
  return given;
}

const withoutPort = (address: string) => {
  const url = parsed(address);
  if (url === null || url.protocol !== "http:" || !LOOPBACK.has(url.hostname)) return null;
  url.port = "";
  return url.href;
};

export function isRegistered(address: string, registered: readonly string[]): boolean {
  if (registered.includes(address)) return true;
  const local = withoutPort(address);
  return local !== null && registered.some((known) => withoutPort(known) === local);
}

export function withAnswer(
  address: string,
  answer: Readonly<Record<string, string | null>>,
): string {
  const query = new URLSearchParams(
    Object.entries(answer).flatMap(([name, value]) => (value === null ? [] : [[name, value]])),
  ).toString();
  const joint = !address.includes("?") ? "?" : /[?&]$/.test(address) ? "" : "&";
  return `${address}${joint}${query}`;
}

export type Destination = { kind: "computer" } | { kind: "site" | "app"; name: string };

export function destinationOf(address: string): Destination {
  const url = new URL(address);
  if (LOOPBACK.has(url.hostname)) return { kind: "computer" };
  return url.protocol === "https:"
    ? { kind: "site", name: url.host }
    : { kind: "app", name: url.protocol.slice(0, -1) };
}
