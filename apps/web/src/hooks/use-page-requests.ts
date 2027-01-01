import { useEffect, useRef, useState } from "react";
import { type PageRequest, readPageRequest } from "~/components/on-page/page-request";

const VERSION = 1;
const SETTLED_MS = 500;

export type Changed = { namespace: string; key: string; language: string; text: string };

export function usePageRequests(onRequest: (request: PageRequest) => void) {
  const latest = useRef(onRequest);
  latest.current = onRequest;
  const [isAlone, setAlone] = useState(false);

  useEffect(() => {
    const page: unknown = window.opener;
    if (page === null || page === undefined) {
      setAlone(true);
      return;
    }
    const say = (kind: "ready" | "got", to: string) =>
      (page as Window).postMessage({ tessera: kind, version: VERSION }, to);
    const hear = ({ source, origin, data }: MessageEvent<unknown>) => {
      if (source !== page) return;
      const request = readPageRequest(origin, data);
      if (request === null) return;
      say("got", origin);
      latest.current(request);
    };
    window.addEventListener("message", hear);
    say("ready", "*");
    return () => window.removeEventListener("message", hear);
  }, []);

  const tell = (origin: string, change: Changed) =>
    (window.opener as Window | null)?.postMessage(
      { tessera: "changed", version: VERSION, ...change },
      origin,
    );
  return { isAlone, tell };
}

export function useSettledPress(onPress: () => void): () => void {
  const shownAt = useRef(Number.POSITIVE_INFINITY);
  useEffect(() => {
    const show = () => {
      shownAt.current = performance.now();
    };
    show();
    window.addEventListener("focus", show);
    return () => window.removeEventListener("focus", show);
  }, []);
  return () => {
    if (performance.now() - shownAt.current >= SETTLED_MS) onPress();
  };
}
