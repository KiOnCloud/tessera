import { hostOf, type Reach, reachOfHost } from "./network-reach";
import { Refusal } from "./refusal";

export const OUTBOUND_TIMEOUT_MS = 5000;
const URL_LENGTH = 1000;

export type OutboundRequest = { headers: Record<string, string>; body: string };
export type SendOutbound = (url: string, request: OutboundRequest) => Promise<{ status: number }>;
export type ReadOutbound = (
  url: string,
  request: { headers: Record<string, string>; mostBytes: number },
) => Promise<{ status: number; text: string | null }>;
export type OutboundProblem = "timeout" | "unreachable" | "private-address";

export class OutboundFailure extends Error {
  readonly problem: OutboundProblem;

  constructor(problem: OutboundProblem) {
    super(`the request did not arrive: ${problem}`);
    this.name = "OutboundFailure";
    this.problem = problem;
  }
}

export const mayReach = (reach: Reach, host: string, privateHosts: readonly string[]): boolean =>
  reach === "public" || (reach === "private" && privateHosts.includes(host));

export function requireReachableHost(url: URL, privateHosts: readonly string[]): string {
  const host = hostOf(url);
  if (!mayReach(reachOfHost(host), host, privateHosts)) {
    throw new OutboundFailure("private-address");
  }
  return host;
}

export function readOutboundUrl(given: string, privateHosts: readonly string[]): string {
  const url = URL.canParse(given.trim()) ? new URL(given.trim()) : null;
  if (url === null || (url.protocol !== "https:" && url.protocol !== "http:")) {
    throw new Refusal(400, "refusal.webhookUrl");
  }
  if (url.username !== "" || url.password !== "") throw new Refusal(400, "refusal.webhookLogin");
  const host = hostOf(url);
  const reach = reachOfHost(host);
  if (reach === "link-local") throw new Refusal(400, "refusal.webhookNever", { host });
  if (!mayReach(reach, host, privateHosts)) {
    throw new Refusal(400, "refusal.webhookPrivate", { host });
  }
  if (url.protocol === "http:" && !privateHosts.includes(host)) {
    throw new Refusal(400, "refusal.webhookHttps");
  }
  url.hash = "";
  if (url.href.length > URL_LENGTH) {
    throw new Refusal(400, "refusal.webhookLong", { max: URL_LENGTH });
  }
  return url.href;
}

export function asOutboundFailure(error: unknown): OutboundFailure {
  if (error instanceof OutboundFailure) return error;
  const name = error instanceof Error ? error.name : "";
  const timedOut = name === "TimeoutError" || name === "AbortError";
  return new OutboundFailure(timedOut ? "timeout" : "unreachable");
}
