import {
  asOutboundFailure,
  OUTBOUND_TIMEOUT_MS,
  requireReachableHost,
  type SendOutbound,
} from "../outbound";

export function createFetchOutbound(privateHosts: readonly string[]): SendOutbound {
  return async (given, { headers, body }) => {
    try {
      const url = new URL(given);
      requireReachableHost(url, privateHosts);
      const response = await fetch(url, {
        method: "POST",
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
      });
      await response.body?.cancel();
      return { status: response.status };
    } catch (error) {
      throw asOutboundFailure(error);
    }
  };
}
