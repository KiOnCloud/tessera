const ITEM_IN_NAME = /\[(0|[1-9]\d{0,4})\](?=\.|$)/g;
export const MAX_NAME_DEPTH = 64;

export const isNestedTooDeep = (name: string) => name.split(".").length > MAX_NAME_DEPTH;

export const LIST_ITEM = /^([\s\S]+)\[(0|[1-9]\d{0,4})\]$/;

type KnownNames = {
  sourceTexts: ReadonlyMap<string, string>;
  wantedNames: ReadonlySet<string>;
};

export function incompleteLists(names: KnownNames): ReadonlySet<string> {
  const { wantedNames, sourceTexts } = names;
  const lists = new Map<string, { wanted: Set<number>; known: Set<number> }>();
  const note = (name: string, isWanted: boolean) => {
    if (isNestedTooDeep(name)) return;
    for (const found of name.matchAll(ITEM_IN_NAME)) {
      const list = name.slice(0, found.index);
      if (list === "") continue;
      const index = Number(found[1]);
      const entry = lists.get(list) ?? { wanted: new Set(), known: new Set() };
      entry.known.add(index);
      if (isWanted) entry.wanted.add(index);
      lists.set(list, entry);
    }
  };
  for (const name of wantedNames) note(name, true);
  for (const name of sourceTexts.keys()) note(name, false);
  const incomplete = new Set<string>();
  for (const [list, { wanted, known }] of lists) {
    const last = [...known].reduce((highest, index) => Math.max(highest, index), 0);
    for (let index = 0; index <= last; index++) {
      const isLeadingGap = index === 0 && !known.has(0) && last > 0;
      if (!wanted.has(index) && !isLeadingGap) incomplete.add(list);
    }
  }
  return incomplete;
}
