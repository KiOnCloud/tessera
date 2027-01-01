import { createContext, createElement, type ReactNode, useContext, useState } from "react";
import { useEditing, useNamespace, useNewestTexts, useOptions, useShown } from "./hooks.ts";
import type { Key, Namespace } from "./keys.ts";
import { createStore, type Options, type Store } from "./store.ts";
import { DEFAULT_NAMESPACE } from "./texts.ts";
import { type Components, type RichValues, type Translate, translatorFor } from "./translate.ts";

export type { Key, Namespace } from "./keys.ts";
export type { Value } from "./message.ts";
export type { Files, Strings } from "./texts.ts";
export type { Components, RichValues, Translate, Values } from "./translate.ts";

// biome-ignore lint/suspicious/noEmptyInterface: an app adds its own keys here with declaration merging
export interface Keys {}

export type TesseraProps = Options & { children?: ReactNode; editing?: boolean | string };

const Context = createContext<Store | null>(null);

function useStore(): Store {
  const store = useContext(Context);
  if (store === null) throw new Error("There is no <Tessera> around this component.");
  return store;
}

export function Tessera({ children, editing = true, ...options }: TesseraProps): ReactNode {
  const [store] = useState(() => createStore(options));
  useOptions(store, options);
  useNewestTexts(store);
  useEditing(store, editing);
  return createElement(Context.Provider, { value: store }, children);
}

export function useT<N extends Namespace = "default">(
  namespace: N = DEFAULT_NAMESPACE as N,
): Translate<N> {
  const store = useStore();
  const shown = useShown(store);
  useNamespace(store, namespace);
  return translatorFor(shown, namespace, store);
}

export type TProps<N extends Namespace> = {
  id: Key<N>;
  namespace?: N;
  values?: RichValues;
  components?: Components;
};

export function T<N extends Namespace = "default">(props: TProps<N>): ReactNode {
  const { id, namespace, values, components } = props;
  return useT(namespace).rich(id, values, components);
}

export function useLanguage(): {
  language: string;
  loading: boolean;
  setLanguage: (language: string) => Promise<void>;
} {
  const store = useStore();
  const { language, loading } = useShown(store);
  return { language, loading, setLanguage: store.setLanguage };
}
