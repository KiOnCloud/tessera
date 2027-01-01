import type { ReactElement, ReactNode } from "react";
import { cloneElement, createElement, Fragment, isValidElement } from "react";
import type { Key, Namespace } from "./keys.ts";
import type { Value } from "./message.ts";
import { piecesOf } from "./pieces.ts";
import { asText, type Piece } from "./show-message.ts";
import type { Shown, Store } from "./store.ts";

export type Values = { readonly [name: string]: Value };
export type RichValues = { readonly [name: string]: Value | ReactNode };
export type Components = { readonly [tag: string]: ReactElement };

export interface Translate<N extends Namespace = "default"> {
  (key: Key<N>, values?: Values): string;
  rich(key: Key<N>, values?: RichValues, components?: Components): ReactNode;
}

const TAG = /<(\/?)([A-Za-z][\w.-]*)\s*(\/?)>/g;
const HOLDS_NOTHING =
  /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr|textarea|script|style)$/;

type Open = { tag: string; nodes: ReactNode[] };
type Tell = (text: string) => void;

class NodeBuilder {
  private readonly open: Open[] = [{ tag: "", nodes: [] }];
  private readonly components: Components;
  private readonly tell: Tell;

  constructor(components: Components, tell: Tell) {
    this.components = components;
    this.tell = tell;
  }

  private get top(): Open {
    return this.open.at(-1) ?? { tag: "", nodes: [] };
  }

  private add(node: ReactNode): void {
    const { nodes } = this.top;
    const before = nodes.at(-1);
    if (typeof node === "string" && typeof before === "string")
      nodes[nodes.length - 1] = before + node;
    else if (node !== "") nodes.push(node);
  }

  private told(nodes: readonly ReactNode[]): readonly ReactNode[] {
    for (const node of nodes) if (typeof node === "string") this.tell(node);
    return nodes;
  }

  private close(isWhole: boolean): void {
    const closed = this.open.pop();
    if (closed === undefined) return;
    const element = this.components[closed.tag];
    const holds =
      isValidElement(element) &&
      closed.nodes.length > 0 &&
      !HOLDS_NOTHING.test(String(element.type));
    if (isWhole && holds) this.add(cloneElement(element, undefined, ...this.told(closed.nodes)));
    else for (const node of [element, ...closed.nodes]) this.add(node);
  }

  private text(text: string): void {
    let at = 0;
    for (const found of text.matchAll(TAG)) {
      const [written, closes, tag = "", isAlone] = found;
      if (!Object.hasOwn(this.components, tag)) continue;
      this.add(text.slice(at, found.index));
      at = found.index + written.length;
      if (isAlone || !closes) this.open.push({ tag, nodes: [] });
      if (isAlone) this.close(false);
      else if (closes && this.open.some((one) => one.tag === tag)) {
        while (this.top.tag !== tag) this.close(false);
        this.close(true);
      }
    }
    this.add(text.slice(at));
  }

  piece(piece: Piece): void {
    if (typeof piece === "string") {
      this.text(piece);
      return;
    }
    const { value } = piece;
    const isWord = ["number", "bigint", "boolean"].includes(typeof value) || value instanceof Date;
    this.add(isWord ? String(value) : (value as ReactNode));
  }

  done(): ReactNode {
    while (this.open.length > 1) this.close(false);
    const nodes = this.told(this.top.nodes);
    return nodes.length > 1 ? createElement(Fragment, null, ...nodes) : nodes[0];
  }
}

export function translatorFor<N extends Namespace>(
  shown: Shown,
  namespace: N,
  store: Pick<Store, "timeZone" | "report" | "seen">,
): Translate<N> {
  const made = shown.made.get(namespace);
  if (made !== undefined) return made as Translate<N>;
  const teller =
    (key: string, language: string): Tell =>
    (text) =>
      store.seen()?.(text, namespace, key, language);

  const text = (key: string, values: Values = {}): string => {
    const { pieces, language } = piecesOf(shown, store, { namespace, key, values });
    const words = asText(pieces);
    teller(key, language)(words);
    return words;
  };
  const rich = (key: string, values: RichValues = {}, components: Components = {}): ReactNode => {
    const { pieces, language } = piecesOf(shown, store, { namespace, key, values });
    const builder = new NodeBuilder(components, teller(key, language));
    for (const piece of pieces) builder.piece(piece);
    return builder.done();
  };
  const translate = Object.assign(text, { rich }) as Translate<N>;
  shown.made.set(namespace, translate);
  return translate;
}
