const LOOPBACK = /^(127\.|::1$|::ffff:127\.)/;
const V4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/;
const V6_GROUPS = 8;
const V6_NETWORK_GROUPS = 4;

function v6Network(address: string): string {
  const [head = "", tail] = address.split("::");
  const front = head === "" ? [] : head.split(":");
  const back = tail === undefined || tail === "" ? [] : tail.split(":");
  const missing = tail === undefined ? 0 : Math.max(0, V6_GROUPS - front.length - back.length);
  const groups = [...front, ...Array.from({ length: missing }, () => "0"), ...back];
  const network = groups.slice(0, V6_NETWORK_GROUPS).map((group) => group.replace(/^0+(?=.)/, ""));
  return `${network.join(":")}::/64`;
}

export function networkOf(headers: Headers, addressHeader: string | undefined): string | null {
  if (addressHeader === undefined) return null;
  const nearest = headers.get(addressHeader)?.split(",").at(-1)?.trim().toLowerCase() ?? "";
  if (nearest === "" || LOOPBACK.test(nearest)) return null;
  const v4 = V4.exec(nearest)?.[1];
  if (v4 !== undefined) return v4;
  return nearest.includes(":") ? v6Network(nearest) : nearest;
}
