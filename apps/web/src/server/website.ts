const LOCAL_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "[::1]"];
export const MAX_WEBSITE_LENGTH = 300;

export function readWebsite(address: string): string | null {
  if (address.length > MAX_WEBSITE_LENGTH || !URL.canParse(address)) return null;
  const { protocol, hostname, origin } = new URL(address);
  const isLocal = protocol === "http:" && LOCAL_HOSTS.includes(hostname);
  return protocol === "https:" || isLocal ? origin : null;
}
