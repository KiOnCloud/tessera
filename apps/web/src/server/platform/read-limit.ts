const MINUTE_MS = 60_000;

export function createReadLimit(
  most: number,
  clock: () => number,
): (network: string) => Promise<boolean> {
  let counted = new Map<string, number>();
  let minute = 0;
  return async (network) => {
    const current = Math.floor(clock() / MINUTE_MS);
    if (current !== minute) {
      counted = new Map();
      minute = current;
    }
    const sent = (counted.get(network) ?? 0) + 1;
    counted.set(network, sent);
    return sent <= most;
  };
}
