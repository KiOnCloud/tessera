import { useCallback, useRef } from "react";

type Entry = { isIntersecting: boolean };
type Watcher = { observe: (node: Element) => void; disconnect: () => void };
type WatcherFactory = (onChange: (entries: Entry[]) => void) => Watcher;

const browserWatcher: WatcherFactory = (onChange) =>
  new IntersectionObserver(onChange, { rootMargin: "600px 0px" });

export function watchVisibility(
  node: Element,
  onVisible: () => void,
  createWatcher: WatcherFactory = browserWatcher,
): () => void {
  const watcher = createWatcher((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) onVisible();
  });
  watcher.observe(node);
  return () => watcher.disconnect();
}

export function useWhenVisible(onVisible: () => void) {
  const latest = useRef(onVisible);
  latest.current = onVisible;
  return useCallback((node: Element | null) => {
    if (node === null) return;
    return watchVisibility(node, () => latest.current());
  }, []);
}
