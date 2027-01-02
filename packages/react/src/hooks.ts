import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import type { Editing } from "./editing.ts";
import { listenForEditing } from "./listen.ts";
import type { Options, Shown, Store } from "./store.ts";

const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

export const useShown = (store: Store): Shown =>
  useSyncExternalStore(store.subscribe, store.now, store.first);

export function useOptions(store: Store, options: Options): void {
  useBeforePaint(() => store.update(options));
  useBeforePaint(() => void store.setLanguage(options.language), [store, options.language]);
}

export function useNewestTexts(store: Store): void {
  useEffect(() => store.start(), [store]);
}

export function useNamespace(store: Store, namespace: string): void {
  useEffect(() => void store.need([namespace]), [store, namespace]);
}

const loadEditing = (): Promise<{ edit: Editing }> => import("./editing.ts");

export function useEditing(store: Store, editing: boolean | string): void {
  useEffect(() => listenForEditing(store, editing, loadEditing), [store, editing]);
}
