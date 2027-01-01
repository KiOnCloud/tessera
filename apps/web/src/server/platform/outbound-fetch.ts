import {
  asOutboundFailure,
  OUTBOUND_TIMEOUT_MS,
  type ReadOutbound,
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

async function readUpTo(response: Response, mostBytes: number): Promise<string | null> {
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  for (;;) {
    const part = await reader?.read();
    if (part?.value === undefined) return text + decoder.decode();
    bytes += part.value.byteLength;
    if (bytes > mostBytes) {
      await reader?.cancel();
      return null;
    }
    text += decoder.decode(part.value, { stream: true });
  }
}

export function createFetchReader(privateHosts: readonly string[]): ReadOutbound {
  return async (given, { headers, mostBytes }) => {
    try {
      const url = new URL(given);
      requireReachableHost(url, privateHosts);
      const response = await fetch(url, {
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
      });
      return { status: response.status, text: await readUpTo(response, mostBytes) };
    } catch (error) {
      throw asOutboundFailure(error);
    }
  };
}
