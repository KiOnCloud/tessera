import { useEffect, useRef } from "react";

export type Debounced<Args extends unknown[]> = {
  call: (...args: Args) => void;
  flush: () => void;
  cancel: () => void;
};

export function debounce<Args extends unknown[]>(
  action: (...args: Args) => void,
  waitMs: number,
): Debounced<Args> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waiting: Args | undefined;
  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
    waiting = undefined;
  };
  const flush = () => {
    const args = waiting;
    cancel();
    if (args !== undefined) action(...args);
  };
  const call = (...args: Args) => {
    clearTimeout(timer);
    waiting = args;
    timer = setTimeout(flush, waitMs);
  };
  return { call, flush, cancel };
}

export function useDebouncedCallback<Args extends unknown[]>(
  action: (...args: Args) => void,
  waitMs: number,
): Debounced<Args> {
  const latest = useRef(action);
  latest.current = action;
  const debounced = useRef<Debounced<Args> | null>(null);
  debounced.current ??= debounce((...args: Args) => latest.current(...args), waitMs);
  const current = debounced.current;
  useEffect(() => current.cancel, [current]);
  return current;
}
