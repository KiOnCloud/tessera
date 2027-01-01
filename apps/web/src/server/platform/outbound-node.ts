import { lookup } from "node:dns/promises";
import { type IncomingMessage, request as requestHttp } from "node:http";
import { request as requestHttps } from "node:https";
import type { LookupFunction } from "node:net";
import { reachOfAddress } from "../network-reach";
import {
  asOutboundFailure,
  mayReach,
  OUTBOUND_TIMEOUT_MS,
  OutboundFailure,
  type ReadOutbound,
  requireReachableHost,
  type SendOutbound,
} from "../outbound";

type Address = { address: string; family: number };
export type Resolve = (host: string) => Promise<Address[]>;

const resolveHost: Resolve = (host) => lookup(host, { all: true });

const answerOnly =
  (addresses: readonly [Address, ...Address[]]): LookupFunction =>
  (_host, options, answer) => {
    if (options.all) answer(null, [...addresses]);
    else answer(null, addresses[0].address, addresses[0].family);
  };

type Sent = { method: "GET" | "POST"; headers: Record<string, string>; body: string };
type Received<Result> = (response: IncomingMessage) => Promise<Result>;

async function exchange<Result>(
  given: string,
  { method, headers, body }: Sent,
  received: Received<Result>,
  privateHosts: readonly string[],
  resolve: Resolve,
): Promise<Result> {
  try {
    const url = new URL(given);
    const host = requireReachableHost(url, privateHosts);
    const signal = AbortSignal.timeout(OUTBOUND_TIMEOUT_MS);
    const [first, ...others] = await resolve(host);
    if (first === undefined) throw new OutboundFailure("unreachable");
    const forbidden = [first, ...others].some(
      ({ address }) => !mayReach(reachOfAddress(address), host, privateHosts),
    );
    if (forbidden) throw new OutboundFailure("private-address");
    const send = url.protocol === "https:" ? requestHttps : requestHttp;
    return await new Promise((settle, fail) => {
      const options = {
        method,
        headers,
        lookup: answerOnly([first, ...others]),
        agent: false,
        signal,
      };
      const sending = send(url, options, (response) => {
        received(response)
          .then(settle, fail)
          .finally(() => response.destroy());
      });
      sending.on("error", fail);
      sending.end(body);
    });
  } catch (error) {
    throw asOutboundFailure(error);
  }
}

export function createNodeOutbound(
  privateHosts: readonly string[],
  resolve: Resolve = resolveHost,
): SendOutbound {
  return (url, { headers, body }) => {
    const sized = { ...headers, "content-length": String(Buffer.byteLength(body)) };
    const answer: Received<{ status: number }> = async ({ statusCode }) => ({
      status: statusCode ?? 0,
    });
    return exchange(url, { method: "POST", headers: sized, body }, answer, privateHosts, resolve);
  };
}

async function readUpTo(response: IncomingMessage, mostBytes: number): Promise<string | null> {
  const parts: Buffer[] = [];
  let bytes = 0;
  for await (const part of response) {
    const piece = Buffer.from(part);
    bytes += piece.byteLength;
    if (bytes > mostBytes) return null;
    parts.push(piece);
  }
  return Buffer.concat(parts).toString("utf8");
}

export function createNodeReader(
  privateHosts: readonly string[],
  resolve: Resolve = resolveHost,
): ReadOutbound {
  return (url, { headers, mostBytes }) =>
    exchange(
      url,
      { method: "GET", headers, body: "" },
      async (response) => ({
        status: response.statusCode ?? 0,
        text: await readUpTo(response, mostBytes),
      }),
      privateHosts,
      resolve,
    );
}
