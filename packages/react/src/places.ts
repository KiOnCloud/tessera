import type { Match } from "./find.ts";

const ATTRIBUTES = [
  "placeholder",
  "alt",
  "aria-label",
  "title",
  "aria-description",
  "aria-valuetext",
  "label",
];
const PRESSABLE =
  "a,button,label,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=option]";
const NOT_SHOWN = /^(script|style|noscript|template|tessera-marks)$/i;
const TEXT = "text";
const NEAR_PX = 6;

export type Place<Source> = {
  source: Source;
  element: Element;
  node: Text | null;
  where: string;
  text: string;
  matches: readonly Match[];
};
export type Search<Source> = (
  text: string,
) => { source: Source; matches: readonly Match[] } | undefined;
type Point = { x: number; y: number };

export function boxesOf({ element, node }: Pick<Place<unknown>, "element" | "node">): DOMRect[] {
  if (node === null) return [element.getBoundingClientRect()];
  const range = document.createRange();
  range.selectNodeContents(node);
  return [...range.getClientRects()];
}

const isBox = ({ width, height }: DOMRect) => width > 1 && height > 1;

export const isShowing = (place: Place<unknown>) =>
  (place.element.checkVisibility?.({ visibilityProperty: true }) ?? true) &&
  boxesOf(place).some(isBox);

function elementAt({ x, y }: Point): Element | null {
  let element = document.elementFromPoint(x, y);
  for (;;) {
    const inner = element?.shadowRoot?.elementFromPoint(x, y) ?? null;
    if (inner === null || inner === element) return element;
    element = inner;
  }
}

export const isInFront = (place: Place<unknown>) =>
  boxesOf(place)
    .filter(isBox)
    .some(({ left, top, width, height }) => {
      const front = elementAt({ x: left + width / 2, y: top + height / 2 });
      return front !== null && (front.contains(place.element) || place.element.contains(front));
    });

function around(element: Element): Element | null {
  if (element.parentElement !== null) return element.parentElement;
  const root = element.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

function spokenTexts(element: Element): [where: string, text: string | null][] {
  const attributes = ATTRIBUTES.map((name): [string, string | null] => [
    name,
    element.getAttribute(name),
  ]);
  if (element instanceof HTMLInputElement && /^(button|submit|reset)$/.test(element.type)) {
    return [["value", element.value], ...attributes];
  }
  if (element instanceof HTMLSelectElement) {
    const options = [...element.selectedOptions, ...element.options];
    return [...options.map((option): [string, string] => [TEXT, option.text]), ...attributes];
  }
  return attributes;
}

export function createPlaces<Source>(search: Search<Source>, ours: Node) {
  function placeOf(
    element: Element,
    node: Text | null,
    where: string,
    text: string | null,
  ): Place<Source>[] {
    const found = text === null || text === "" ? undefined : search(text);
    return text === null || found === undefined ? [] : [{ element, node, where, text, ...found }];
  }

  const spokenBy = (element: Element): Place<Source>[] =>
    spokenTexts(element).flatMap(([where, text]) => placeOf(element, null, where, text));

  function written(node: Text): Place<Source>[] {
    const element = node.parentElement;
    return element === null || element.localName === "textarea"
      ? []
      : placeOf(element, node, TEXT, node.data);
  }

  function within(root: Element): Place<Source>[] {
    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      (node) =>
        node instanceof Element && NOT_SHOWN.test(node.localName)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    );
    const places: Place<Source>[] = [];
    for (let node: Node | null = walker.currentNode; node !== null; node = walker.nextNode()) {
      if (node instanceof Element) places.push(...spokenBy(node));
      if (node instanceof Text) places.push(...written(node));
    }
    return places;
  }

  const distance = (place: Place<Source>, { x, y }: Point) =>
    Math.min(
      ...boxesOf(place).map(({ left, right, top, bottom }) =>
        Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom)),
      ),
    );

  function nearest(places: readonly Place<Source>[], point: Point): Place<Source> | undefined {
    return places.toSorted((a, b) => distance(a, point) - distance(b, point))[0];
  }

  function at(point: Point): Place<Source> | undefined {
    const top = elementAt(point);
    if (top === null || top.getRootNode() === ours.getRootNode()) return undefined;
    const texts = [...top.childNodes].filter((node) => node instanceof Text);
    const under = nearest(texts.flatMap(written), point);
    if (under !== undefined && distance(under, point) < NEAR_PX) return under;
    for (let element: Element | null = top; element !== null; element = around(element)) {
      const words = element.matches(PRESSABLE)
        ? nearest(
            within(element).filter(({ node }) => node !== null),
            point,
          )
        : undefined;
      const place = words ?? spokenBy(element)[0];
      if (place !== undefined) return place;
    }
    return undefined;
  }

  return { at, within, spokenBy };
}
