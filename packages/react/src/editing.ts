import { type Changed, createEditWindow } from "./edit-window.ts";
import { createFinder, idOf, isSame, type Match, rewritten } from "./find.ts";
import { STILL_WITHIN_PX } from "./listen.ts";
import { createMarks } from "./marks.ts";
import { boxesOf, createPlaces, isInFront, isShowing, type Place } from "./places.ts";
import type { Store } from "./store.ts";
import { words } from "./words.ts";

const PRESSES = [
  "pointerdown",
  "mousedown",
  "pointerup",
  "mouseup",
  "click",
  "auxclick",
  "dblclick",
  "contextmenu",
] as const;
const NEXT = ["ArrowRight", "ArrowDown"];
const BACK = ["ArrowLeft", "ArrowUp"];
const NOTE_MS = 4000;
const RENDERED_WITHIN_MS = 50;

type Source = {
  store: Store;
  instance: URL;
  finder: ReturnType<typeof createFinder>;
  signal: AbortSignal;
  awake: Promise<void> | null;
};
type Spot = Place<Source>;
type Shown = Match & { where: string };
export type Editor = { choose: (event: Event) => void };
export type Editing = (store: Store, instance: URL, signal: AbortSignal) => Editor;

const sources = new Set<Source>();
let page: ReturnType<typeof editPage> | null = null;

export const edit: Editing = (store, instance, signal) => {
  const source: Source = { store, instance, finder: createFinder(), signal, awake: null };
  sources.add(source);
  page ??= editPage();
  const { choose, join, left, end } = page;
  join(source);
  signal.addEventListener("abort", () => {
    sources.delete(source);
    if (sources.size > 0) return left(source);
    page = null;
    end();
  });
  return { choose };
};

function findSource(text: string): { source: Source; matches: readonly Match[] } | undefined {
  const all = [...sources].map((source) => ({ source, matches: source.finder.find(text) }));
  return (
    all.find(({ matches }) => matches[0]?.seen) ?? all.find(({ matches }) => matches.length > 0)
  );
}

function editPage() {
  const ended = new AbortController();
  const { signal } = ended;
  const marks = createMarks();
  const places = createPlaces(findSource, marks.layer);
  const pressed = new Map<string, Spot>();
  let asking: Source | null = null;

  const editWindow = createEditWindow(
    {
      changed: (change) => void show(change),
      blocked: () => note(words().blocked),
      lost: () =>
        asking?.store.report(
          "The editing window cannot answer. A site that sends Cross-Origin-Opener-Policy: same-origin has to send same-origin-allow-popups instead.",
        ),
    },
    signal,
  );

  function join({ store, finder, signal }: Source): void {
    const learn = () => {
      finder.know(store.known());
      draw();
    };
    store.watch(finder.see);
    learn();
    signal.addEventListener("abort", store.subscribe(learn));
  }
  const wake = () =>
    Promise.all(
      [...sources].map((source) => {
        source.awake ??= source.store.need(source.store.namespacesThere());
        return source.awake;
      }),
    );

  function stringsAt({ source, element, where, matches }: Spot): Shown[] {
    const spoken = places.spokenBy(element).filter((place) => place.source === source);
    const all = [{ where, matches }, ...spoken].flatMap((place) =>
      place.matches.map((match) => ({ ...match, where: place.where })),
    );
    return all.filter((one, at) => all.findIndex((other) => isSame(one, other)) === at);
  }

  function press(place: Spot): void {
    const { store, instance } = place.source;
    if (asking !== null && asking.store.from !== store.from) pressed.clear();
    asking = place.source;
    const strings = stringsAt(place);
    for (const one of strings) pressed.set(idOf(one), place);
    const { language, languages } = store.now();
    editWindow.press({
      instance,
      address: new URL(store.from ?? "", location.href).href,
      language,
      languages,
      strings: strings.map(({ namespace, key, language, where, seen }) => ({
        namespace,
        key,
        language,
        where,
        seen,
      })),
    });
  }

  async function show({ namespace, key, language, text }: Changed): Promise<void> {
    const name = { namespace, key };
    const place = pressed.get(idOf(name));
    if (place === undefined || !place.source.store.now().languages.includes(language)) return;
    const { from } = place.source.store;
    const before = places
      .within(document.documentElement)
      .filter(({ source }) => source.store.from === from);
    for (const { store } of sources) {
      if (store.from === from) store.edit(namespace, language, key, text);
    }
    await new Promise((done) => setTimeout(done, RENDERED_WITHIN_MS));
    for (const { source, element, node, where, text: old, matches } of before) {
      const now = source.store.now().find(namespace, key);
      const match = matches.find((one) => isSame(one, name));
      const isPressed = element === place.element && node === place.node && where === place.where;
      const isCertain = matches.length === 1 || (isPressed && !matches.some(({ seen }) => seen));
      const shown = node === null ? element.getAttribute(where) : node.data;
      if (typeof now === "string" || match === undefined || !isCertain || shown !== old) continue;
      const next = rewritten(now.text, match, now.language)?.trim();
      if (next === undefined) continue;
      const whole = `${/^\s*/.exec(old)?.[0] ?? ""}${next}${/\s*$/.exec(old)?.[0] ?? ""}`;
      if (node === null) element.setAttribute(where, whole);
      else node.data = whole;
    }
  }

  let choosing: "touch" | "keys" | null = null;
  let pointer: { x: number; y: number } | null = null;
  let current: Spot | undefined;
  let focused: Element | null = null;
  let noted: ReturnType<typeof setTimeout> | undefined;
  let drawing = 0;

  function labelOf(place: Spot): string {
    const [first, ...others] = stringsAt(place);
    const name = first?.key ?? "";
    return others.length > 0 ? `${name}  +${others.length}` : name;
  }

  function draw(): void {
    cancelAnimationFrame(drawing);
    drawing = requestAnimationFrame(() => {
      if (signal.aborted) return;
      if (choosing === "touch") {
        const all = places.within(document.body).filter(isInFront);
        return marks.draw(all.map((place) => ({ boxes: boxesOf(place) })));
      }
      if (choosing === null) current = pointer === null ? undefined : places.at(pointer);
      if (choosing === null && pointer === null && noted === undefined) return marks.clear();
      marks.draw(
        current === undefined ? [] : [{ boxes: boxesOf(current), label: labelOf(current) }],
      );
    });
  }

  function guide(): void {
    const { tap, done, keys } = words();
    if (choosing === "touch") marks.show(tap, { label: done, press: leave });
    else marks.show(keys);
  }

  function note(text: string): void {
    clearTimeout(noted);
    marks.show(text);
    marks.say(text);
    noted = setTimeout(() => {
      noted = undefined;
      if (choosing === null) draw();
      else guide();
    }, NOTE_MS);
  }

  function leave(): void {
    choosing = null;
    current = undefined;
    pointer = null;
    marks.clear();
    if (focused instanceof HTMLElement || focused instanceof SVGElement) {
      focused.focus({ preventScroll: true });
    }
    focused = null;
  }

  function firstFrom(all: readonly Spot[]): number {
    const start = focused === document.body ? null : focused;
    const at = all.findIndex(({ element }) =>
      start === null
        ? element.getBoundingClientRect().bottom > 0
        : start.contains(element) ||
          (start.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    );
    return Math.max(at, 0);
  }

  function step(by: number): void {
    const all = places.within(document.body).filter(isShowing);
    const at = all.findIndex(
      ({ element, node, where }) =>
        element === current?.element && node === current.node && where === current.where,
    );
    const next = all[at < 0 ? firstFrom(all) : (at + by + all.length) % all.length];
    if (next === undefined) {
      note(words().none);
      return;
    }
    current = next;
    const [box] = boxesOf(next);
    if (box !== undefined && (box.top < 0 || box.bottom > window.innerHeight)) {
      next.element.scrollIntoView({ block: "center", behavior: "instant" });
    }
    marks.say(`${next.text}, ${labelOf(next)}`);
    draw();
  }

  let heard: Event | null = null;
  async function choose(event: Event): Promise<void> {
    if (event === heard) return;
    heard = event;
    if (choosing !== null) return leave();
    choosing = event.type === "touchstart" ? "touch" : "keys";
    focused = document.activeElement;
    guide();
    if (choosing === "keys") {
      marks.layer.setAttribute("role", "application");
      marks.layer.setAttribute("aria-label", words().choose);
      marks.layer.focus({ preventScroll: true });
    }
    await wake();
    if (choosing === "keys") step(0);
    else draw();
  }

  const swallow = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  let held: { place: Spot | undefined; x: number; y: number } | null = null;
  for (const name of PRESSES) {
    window.addEventListener(
      name,
      (event) => {
        if (!event.isTrusted || event.composedPath().includes(marks.host)) return;
        const { clientX: x, clientY: y } = event;
        if (name === "pointerdown") {
          const isMeant = choosing !== null || (event.altKey && !event.ctrlKey);
          const place = event.button === 0 && isMeant ? places.at({ x, y }) : undefined;
          held = place !== undefined || choosing !== null ? { place, x, y } : null;
        }
        if (held === null) return;
        swallow(event);
        if (name !== "pointerup" || held.place === undefined) return;
        if (Math.hypot(held.x - x, held.y - y) < STILL_WITHIN_PX) press(held.place);
        held = { place: undefined, x, y };
      },
      { signal, capture: true },
    );
  }
  window.addEventListener(
    "pointercancel",
    () => {
      held = null;
    },
    { signal },
  );

  window.addEventListener(
    "pointermove",
    ({ altKey, ctrlKey, clientX: x, clientY: y }) => {
      if (choosing !== null) return;
      const wasPointing = pointer !== null;
      pointer = altKey && !ctrlKey ? { x, y } : null;
      if (pointer !== null) void wake();
      if (pointer !== null || wasPointing) draw();
    },
    { signal, passive: true },
  );
  const rest = () => {
    if (choosing !== null || pointer === null) return;
    pointer = null;
    draw();
  };
  window.addEventListener("blur", rest, { signal });
  window.addEventListener(
    "keyup",
    ({ key }) => {
      if (key === "Alt") rest();
    },
    { signal },
  );
  for (const name of ["scroll", "resize"]) {
    window.addEventListener(
      name,
      () => {
        if (choosing !== null || pointer !== null) draw();
      },
      { signal, capture: true, passive: true },
    );
  }

  window.addEventListener(
    "keydown",
    (event) => {
      const { key, shiftKey } = event;
      if (choosing === null) return;
      const isBack = BACK.includes(key) || (key === "Tab" && shiftKey);
      if (key === "Escape") leave();
      else if (choosing !== "keys") return;
      else if (isBack || key === "Tab" || NEXT.includes(key)) step(isBack ? -1 : 1);
      else if ((key === "Enter" || key === " ") && current !== undefined) press(current);
      else return;
      swallow(event);
    },
    { signal, capture: true },
  );

  signal.addEventListener("abort", () => {
    clearTimeout(noted);
    if (choosing === null) marks.clear();
    else leave();
  });

  return {
    choose: (event: Event) => void choose(event),
    join,
    left(source: Source) {
      if (current?.source === source) current = undefined;
      draw();
    },
    end: () => ended.abort(),
  };
}
