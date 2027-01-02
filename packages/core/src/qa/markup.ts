import type { Edit, Finding } from "./finding";
import type { TextPair, Token, VisibleText } from "./visible-text";

type Tag = {
  name: string;
  kind: "open" | "close" | "alone";
  text: string;
  start: number;
  end: number;
};
type Fault = { id: string; name: string; problem: string };

const tagNames = (list: string): ReadonlySet<string> => new Set(list.split(" "));
const htmlTags = tagNames(
  "a abbr address article aside b bdi bdo big blockquote body br button caption center cite code col dd del details dfn div dl dt em figcaption figure font footer form h1 h2 h3 h4 h5 h6 head header hr html i img input ins kbd label li main mark nav nobr ol option p pre q s samp section select small span strike strong sub summary sup table tbody td textarea tfoot th thead time tr tt u ul var video wbr",
);
const tagsWithoutEnd = tagNames("br hr img input wbr");
const tagsWithOptionalEnd = tagNames("p li td tr th dt dd option tbody thead tfoot");

function readTag({ text, start, end }: Token): Tag | null {
  const match = /^<(\/?)([A-Za-z][\w.:-]*|\d+)/.exec(text);
  const written = match?.[2];
  if (match === null || written === undefined) return null;
  const lowered = written.toLowerCase();
  const name = htmlTags.has(lowered) ? lowered : written;
  const standsAlone = tagsWithoutEnd.has(name) || text.endsWith("/>");
  return {
    name,
    kind: standsAlone ? "alone" : match[1] === "/" ? "close" : "open",
    text,
    start,
    end,
  };
}

function findTags({ tokens }: VisibleText, namesInOtherText: ReadonlySet<string>): Tag[] {
  const tags = tokens.flatMap((token) => (token.kind === "tag" ? (readTag(token) ?? []) : []));
  const closed = new Set(tags.flatMap(({ kind, name }) => (kind === "open" ? [] : [name])));
  return tags.filter(
    ({ name }) => htmlTags.has(name) || closed.has(name) || namesInOtherText.has(name),
  );
}

function findFaults(tags: readonly Tag[], mayStayOpen: ReadonlySet<string>): Fault[] {
  const faults: Fault[] = [];
  const open: Tag[] = [];
  const openCount = new Map<string, number>();
  const crossings: { inner: Tag; outer: string }[] = [];
  const countOpen = (name: string, change: number) =>
    openCount.set(name, (openCount.get(name) ?? 0) + change);

  for (const tag of tags) {
    if (tag.kind === "open") {
      open.push(tag);
      countOpen(tag.name, 1);
    } else if (tag.kind === "close") {
      if ((openCount.get(tag.name) ?? 0) === 0) {
        faults.push({
          id: `</${tag.name}>`,
          name: tag.name,
          problem: `${tag.text} has no <${tag.name}> before it`,
        });
        continue;
      }
      const at = open.findLastIndex(({ name }) => name === tag.name);
      const inner = open[at + 1];
      if (inner !== undefined) crossings.push({ inner, outer: tag.name });
      open.splice(at, 1);
      countOpen(tag.name, -1);
    }
  }

  const unclosed = new Set(open);
  for (const { inner, outer } of crossings) {
    if (unclosed.has(inner) || mayStayOpen.has(inner.name)) continue;
    faults.push({
      id: `<${inner.name}><${outer}>`,
      name: inner.name,
      problem: `<${inner.name}> and <${outer}> are closed in the wrong order`,
    });
  }
  for (const { name, text } of open) {
    if (mayStayOpen.has(name)) continue;
    faults.push({ id: `<${name}>`, name, problem: `${text} is not closed` });
  }
  return faults;
}

function tallyBy<Item>(items: readonly Item[], keyOf: (item: Item) => string): Map<string, Item[]> {
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const group = groups.get(keyOf(item));
    if (group === undefined) groups.set(keyOf(item), [item]);
    else group.push(item);
  }
  return groups;
}

const spacedTag = /<\s{0,3}(\/?)\s{0,3}([A-Za-z][\w.:-]{0,60}|\d{1,9})\s{0,3}(\/?)\s{0,3}>/g;

function closeUpSpacedTags(text: string, names: ReadonlySet<string>): Edit[] {
  return [...text.matchAll(spacedTag)].flatMap((match) => {
    const [written, slash = "", name = "", selfClosing = ""] = match;
    if (!names.has(name) || !/^<\/?\s/.test(written)) return [];
    const start = match.index;
    return [{ start, end: start + written.length, text: `<${slash}${name}${selfClosing}>` }];
  });
}

function repairTags(pair: TextPair, tags: readonly Tag[], wanted: readonly Tag[]): Edit[] {
  const { source, target } = pair;
  const spaced = closeUpSpacedTags(target.text, new Set(wanted.map(({ name }) => name)));
  if (spaced.length > 0) return spaced;

  const namesMatch = tags.every((tag, index) => tag.name === wanted[index]?.name);
  if (!namesMatch) return [];
  if (tags.length === wanted.length) {
    return tags.flatMap((tag, index) => {
      const meant = wanted[index];
      return meant === undefined || meant.kind === tag.kind
        ? []
        : [{ start: tag.start, end: tag.end, text: meant.text }];
    });
  }
  const last = wanted.at(-1);
  const onlyLastIsMissing = tags.length === wanted.length - 1 && last?.kind === "close";
  return onlyLastIsMissing && last.end === source.text.length
    ? [{ start: target.text.length, end: target.text.length, text: last.text }]
    : [];
}

export function checkTags(pair: TextPair): Finding[] {
  const { source, target } = pair;
  if (!source.text.includes("<") && !target.text.includes("<")) return [];
  const wanted = findTags(source, new Set());
  const tags = findTags(target, new Set(wanted.map(({ name }) => name)));
  if (wanted.length === 0 && tags.length === 0) return [];

  const closedInSource = new Set(
    wanted.flatMap(({ kind, name }) => (kind === "close" ? [name] : [])),
  );
  const mayStayOpen = new Set([...tagsWithOptionalEnd].filter((name) => !closedInSource.has(name)));
  const faultsInSource = tallyBy(findFaults(wanted, tagsWithOptionalEnd), ({ id }) => id);
  const faults = findFaults(tags, mayStayOpen).filter(
    ({ id }) => faultsInSource.get(id)?.pop() === undefined,
  );
  const broken = new Set(faults.map(({ name }) => name));

  const starting = (list: readonly Tag[]) =>
    tallyBy(
      list.filter(({ kind, name }) => kind !== "close" && !broken.has(name)),
      ({ name }) => name,
    );
  const given = starting(tags);
  const needed = starting(wanted);
  const missing = [...needed].flatMap(([name, group]) =>
    (given.get(name)?.length ?? 0) < group.length ? group.slice(0, 1) : [],
  );
  const extra = [...given].flatMap(([name, group]) =>
    group.length > (needed.get(name)?.length ?? 0) ? group.slice(0, 1) : [],
  );
  if (faults.length + missing.length + extra.length === 0) return [];

  const repair = repairTags(pair, tags, wanted);
  const edits = repair.length > 0 ? repair : undefined;
  return [
    ...faults.map(
      ({ id, problem }): Finding => ({ check: "broken-tags", detail: id, problem, edits }),
    ),
    ...missing.map(
      ({ name, text }): Finding => ({
        check: "tags",
        detail: `missing <${name}>`,
        problem: `The tag ${text} is missing`,
        edits,
      }),
    ),
    ...extra.map(
      ({ name, text }): Finding => ({
        check: "tags",
        detail: `extra <${name}>`,
        problem: `The tag ${text} is not in the source as often`,
        edits,
      }),
    ),
  ];
}
