import { lookup } from "node:dns/promises";
import { request as requestHttp } from "node:http";
import { request as requestHttps } from "node:https";
import type { LookupFunction } from "node:net";
import { reachOfAddress } from "../network-reach";
import {
  asOutboundFailure,
  mayReach,
  OUTBOUND_TIMEOUT_MS,
  OutboundFailure,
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

export function createNodeOutbound(
  privateHosts: readonly string[],
  resolve: Resolve = resolveHost,
): SendOutbound {
  return async (given, { headers, body }) => {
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
          method: "POST",
          headers: { ...headers, "content-length": Buffer.byteLength(body) },
          lookup: answerOnly([first, ...others]),
          agent: false,
          signal,
        };
        const sending = send(url, options, (response) => {
          settle({ status: response.statusCode ?? 0 });
          response.destroy();
        });
        sending.on("error", fail);
        sending.end(body);
      });
    } catch (error) {
      throw asOutboundFailure(error);
    }
  };
}
