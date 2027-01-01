import { type Alteration, type FileEditor, leftOut, reasonOf, Unholdable } from "./file-format";
import { incompleteLists, isNestedTooDeep, LIST_ITEM, MAX_NAME_DEPTH } from "./list-names";
import {
  byCategory,
  type Category,
  categoriesOf,
  type FileForms,
  fromFileForms,
  isBranching,
  isCategory,
  onlyOther,
  type Part,
  type PluralStyle,
  readPlural,
  toFileForms,
  withEveryCategory,
  writePlural,
} from "./plurals";
import type {
  FreshValue,
  GroupChange,
  GroupNode,
  Insertion,
  ListNode,
  TextTree,
  TreeMember,
  TreeNode,
} from "./text-tree";
import type { Entry, FormatLoss } from "./types";

const SEPARATOR = ".";
const ORDINAL_ENDING = "_ordinal";
const PLURAL_NAME = /^([\s\S]+)_(zero|one|two|few|many|other)$/;

export type PluralNotation = {
  style: PluralStyle;
  placement: "names" | "group";
  read(text: string): Part[];
  write(parts: readonly Part[]): string;
};

type NestedDialect = {
  checkKey?: (key: string) => void;
  isFlat: boolean;
  hasLists: boolean;
  plurals: PluralNotation | null;
};

type NestedOptions = {
  lang: string;
  sourceTexts: ReadonlyMap<string, string>;
  wantedNames: ReadonlySet<string>;
};

type PluralPart = { node: TreeNode; member: TreeMember };

type Slot =
  | { kind: "text"; node: TreeNode; member: TreeMember | null; group: GroupNode | null }
  | {
      kind: "plural";
      ordinal: boolean;
      parts: ReadonlyMap<Category, PluralPart>;
      stem: string;
      group: GroupNode;
      holder: { member: TreeMember; group: GroupNode } | null;
    };

type Branch = Map<string, string | Branch | { forms: ReadonlyMap<string, string> }>;
type Container = GroupNode | Extract<TreeNode, { kind: "empty" }>;

const isBranch = (value: string | Branch | { forms: unknown } | undefined): value is Branch =>
  value instanceof Map;

const textOf = (node: TreeNode) => (node.kind === "text" ? node.text : undefined);

const separatorsFromTheEnd = (name: string) =>
  [...name.matchAll(/\./g)].map((found) => found.index).reverse();

const sameParts = (a: readonly Part[], b: readonly Part[]) =>
  JSON.stringify(a) === JSON.stringify(b);

export function canonicalNested(notation: PluralNotation, text: string, lang: string): string {
  try {
    const plural = readPlural(text);
    const forms =
      plural === null ? onlyOther(notation.read(text)) : toFileForms(plural, lang, notation.style);
    const all = withEveryCategory(forms, lang, plural?.ordinal ?? false);
    return JSON.stringify([...all].map(([name, parts]) => [name, notation.write(parts)]));
  } catch (error) {
    if (error instanceof Unholdable) return JSON.stringify(text);
    throw error;
  }
}

export function editNestedTexts(
  tree: TextTree,
  dialect: NestedDialect,
  options: NestedOptions,
  base: { root: Container; holder: { member: TreeMember; group: GroupNode } | null } = {
    root: tree.root,
    holder: null,
  },
): FileEditor<string> {
  const { plurals, isFlat, hasLists } = dialect;
  const { lang } = options;
  const entries: Entry[] = [];
  const losses: FormatLoss[] = [];
  const slots = new Map<string, Slot>();
  const unreadable = new Map<string, string>();
  const parents = new Map<Container, { member: TreeMember; group: GroupNode }>();
  if (base.holder !== null) parents.set(base.root, base.holder);

  const refuse = (name: string, reason: string) => {
    unreadable.set(name, reason);
    losses.push(leftOut(name, reason));
  };

  const addPlural = (
    name: string,
    slot: Extract<Slot, { kind: "plural" }>,
    notation: PluralNotation,
  ) => {
    try {
      const forms = new Map(
        [...slot.parts].map(([category, { node }]) => [
          category,
          notation.read(textOf(node) ?? ""),
        ]),
      );
      const plural = fromFileForms(forms, lang, notation.style, slot.ordinal);
      slots.set(name, slot);
      entries.push({ name, text: writePlural(plural) });
    } catch (error) {
      refuse(name, reasonOf(error));
    }
  };

  const hasCount = (notation: PluralNotation, text: string) =>
    notation.read(text).some((part) => part.kind === "count");

  const looksPlural = (
    notation: PluralNotation,
    texts: ReadonlyMap<Category, string | undefined>,
    hasSibling: () => boolean,
  ): boolean => {
    const other = texts.get("other");
    if (other === undefined || [...texts.values()].includes(undefined)) return false;
    if (texts.size > 1 || hasCount(notation, other)) return true;
    return categoriesOf(lang).length === 1 && !hasSibling();
  };

  const pluralsByName = (group: GroupNode, prefix: string, notation: PluralNotation) => {
    const names = new Map(group.members.map((member) => [member.name, member]));
    const stems = new Map<string, Map<Category, PluralPart>>();
    for (const member of group.members) {
      const [, stem, category] = PLURAL_NAME.exec(member.name) ?? [];
      if (stem === undefined || category === undefined || !isCategory(category)) continue;
      const parts = stems.get(stem) ?? new Map<Category, PluralPart>();
      parts.set(category, { node: member.value, member });
      stems.set(stem, parts);
    }
    const found = new Map<TreeMember, { name: string; slot: Extract<Slot, { kind: "plural" }> }>();
    const members = new Set<TreeMember>();
    const claimed = new Set<string>();
    const ordered = [...stems].sort(
      ([a], [b]) => Number(a.endsWith(ORDINAL_ENDING)) - Number(b.endsWith(ORDINAL_ENDING)),
    );
    for (const [stem, parts] of ordered) {
      const ordinal = stem.endsWith(ORDINAL_ENDING) && stem.length > ORDINAL_ENDING.length;
      const own = ordinal ? stem.slice(0, -ORDINAL_ENDING.length) : stem;
      const isTaken = claimed.has(own) || names.has(own);
      const key = ordinal && isTaken ? stem : own;
      if (names.has(key)) continue;
      const texts = new Map([...parts].map(([name, { node }]) => [name, textOf(node)]));
      const hasSibling = () =>
        group.members.some(({ name }) => name.startsWith(`${stem}_`) && name !== `${stem}_other`);
      if (!looksPlural(notation, texts, hasSibling)) continue;
      claimed.add(key);
      const slot = {
        kind: "plural",
        ordinal,
        parts,
        stem: `${stem}_`,
        group,
        holder: null,
      } as const;
      const [first] = parts.values();
      for (const { member } of parts.values()) members.add(member);
      if (first !== undefined) found.set(first.member, { name: prefix + key, slot });
    }
    return { found, members };
  };

  const visitGroup = (group: GroupNode, prefix: string): void => {
    const named =
      plurals?.placement === "names" ? pluralsByName(group, prefix, plurals) : undefined;
    for (const member of group.members) {
      const plural = named?.found.get(member);
      if (plural !== undefined && plurals !== null) addPlural(plural.name, plural.slot, plurals);
      if (named?.members.has(member)) continue;
      visit(member.value, prefix + member.name, member, group);
    }
  };

  const visit = (
    node: TreeNode,
    name: string,
    member: TreeMember | null,
    group: GroupNode | null,
  ): void => {
    if (node.kind === "other") {
      refuse(name, node.why);
      return;
    }
    if (node.kind === "text" || node.kind === "empty") {
      slots.set(name, { kind: "text", node, member, group });
      if (node.kind === "text") entries.push({ name, text: node.text });
      if (node.kind === "empty" && member !== null && group !== null) {
        parents.set(node, { member, group });
      }
      return;
    }
    if (isFlat) {
      refuse(name, "is a group of texts, which a flat file does not have");
      return;
    }
    if (node.kind === "list" && !hasLists) {
      refuse(name, "is a list");
      return;
    }
    if (node.kind === "list") {
      node.items.forEach((item, index) => {
        visit(item, `${name}[${index}]`, null, null);
      });
      return;
    }
    if (plurals?.placement === "group" && member !== null && group !== null) {
      const texts = new Map(node.members.map((form) => [form.name, textOf(form.value)]));
      const isPlural =
        [...texts.keys()].every(isCategory) &&
        looksPlural(plurals, texts as ReadonlyMap<Category, string | undefined>, () => false);
      if (isPlural) {
        const parts = new Map(
          node.members.map((form) => [form.name as Category, { node: form.value, member: form }]),
        );
        const slot = { kind: "plural", ordinal: false, parts, stem: "", group: node } as const;
        addPlural(name, { ...slot, holder: { member, group } }, plurals);
        return;
      }
    }
    if (member !== null && group !== null) parents.set(node, { member, group });
    visitGroup(node, name + SEPARATOR);
  };

  if (base.root.kind === "group") visitGroup(base.root, "");

  const texts = new Map<TreeNode, string>();
  const removed = new Set<TreeMember>();
  const removedFrom = new Map<Container, Set<TreeMember>>();
  const added = new Map<Container, Insertion[]>();
  const appended = new Map<ListNode, FreshValue[]>();
  const branches = new Map<Container, Branch>();
  const incomplete = hasLists ? incompleteLists(options) : new Set<string>();

  const refuseShared = (group: GroupNode | null) => {
    if (group?.shared !== undefined) {
      throw new Unholdable(`stands in a part of the file that is shared as *${group.shared}`);
    }
  };
  const insert = (group: Container, insertion: Insertion) => {
    const insertions = added.get(group) ?? [];
    insertions.push(insertion);
    added.set(group, insertions);
  };
  const membersByName = new Map<Container, Map<string, TreeMember>>();
  const memberNamed = (group: Container, name: string): TreeMember | undefined => {
    if (group.kind === "empty") return undefined;
    let members = membersByName.get(group);
    if (members === undefined) {
      members = new Map(group.members.map((member) => [member.name, member]));
      membersByName.set(group, members);
    }
    return members.get(name);
  };
  const drop = (group: GroupNode, member: TreeMember) => {
    if (member.inherited) throw new Unholdable("is taken over from another part of the file");
    removed.add(member);
    removedFrom.set(group, (removedFrom.get(group) ?? new Set()).add(member));
  };

  const formsFor = (
    text: string,
    notation: PluralNotation,
  ): { forms: FileForms; ordinal: boolean } => {
    const plural = readPlural(text);
    return plural === null
      ? { forms: onlyOther(notation.read(text)), ordinal: false }
      : { forms: toFileForms(plural, lang, notation.style), ordinal: plural.ordinal };
  };

  const setPlural = (slot: Extract<Slot, { kind: "plural" }>, text: string) => {
    if (plurals === null) return;
    const wanted = formsFor(text, plurals);
    if (isBranching(text) && wanted.ordinal !== slot.ordinal) {
      throw new Unholdable("counts amounts in one place and positions in the other");
    }
    refuseShared(slot.group);
    const needed = new Set(categoriesOf(lang, slot.ordinal));
    const other = wanted.forms.get("other") ?? [];
    const target = new Map(wanted.forms);
    for (const category of slot.parts.keys()) {
      if (!target.has(category) && needed.has(category)) target.set(category, other);
    }
    const written = new Map([...target].map(([name, parts]) => [name, plurals.write(parts)]));
    const order = [...written.keys()].sort(byCategory);
    for (const [category, { node, member }] of slot.parts) {
      const parts = target.get(category);
      if (parts === undefined) {
        drop(slot.group, member);
      } else if (!sameParts(plurals.read(textOf(node) ?? ""), parts)) {
        if (member.inherited) throw new Unholdable("is taken over from another part of the file");
        texts.set(node, written.get(category) ?? "");
      }
    }
    for (const category of order) {
      if (slot.parts.has(category)) continue;
      const before = order
        .slice(0, order.indexOf(category))
        .findLast((name) => slot.parts.has(name));
      const fallback = [...slot.parts.values()].at(-1)?.member;
      const after = (before && slot.parts.get(before)?.member) ?? fallback;
      insert(slot.group, {
        name: slot.stem + category,
        value: written.get(category) ?? "",
        ...(after === undefined ? {} : { after }),
      });
    }
  };

  const setText = (slot: Extract<Slot, { kind: "text" }>, text: string) => {
    const current = textOf(slot.node) ?? "";
    if (plurals !== null && isBranching(text) && !isBranching(current)) {
      throw new Unholdable("is a plural or a select, and the file has one text for this key");
    }
    if (slot.member?.inherited && slot.group !== null) {
      refuseShared(slot.group);
      insert(slot.group, { name: slot.member.name, value: text });
      return;
    }
    refuseShared(slot.group);
    texts.set(slot.node, text);
  };

  const usesDottedNames =
    isFlat ||
    (tree.root.members.length > 0 &&
      base.root === tree.root &&
      tree.root.members.every(({ value }) => value.kind === "text") &&
      tree.root.members.some(({ name }) => name.includes(SEPARATOR)));

  const locate = (
    from: Container,
    name: string,
  ): { container: Container; rest: string } | ListNode => {
    if (from.kind === "empty" || usesDottedNames) return { container: from, rest: name };
    const item = LIST_ITEM.exec(name);
    if (item !== null) {
      const list = memberNamed(from, item[1] ?? "")?.value;
      if (list?.kind === "list") {
        const next = list.items.length + (appended.get(list)?.length ?? 0);
        if (Number(item[2]) !== next) throw new Unholdable("has no place in the list of the file");
        return list;
      }
    }
    for (const end of separatorsFromTheEnd(name)) {
      const child = memberNamed(from, name.slice(0, end));
      if (child === undefined || removed.has(child)) continue;
      if (child.value.kind === "group" || child.value.kind === "empty") {
        if (child.value.kind === "empty" && texts.has(child.value)) {
          throw new Unholdable("belongs to a group whose name is a text in the file");
        }
        return locate(child.value, name.slice(end + 1));
      }
      throw new Unholdable("belongs to a group whose name is a text in the file");
    }
    const list = LIST_ITEM.exec(name.split(SEPARATOR)[0] ?? "")?.[1];
    if (list !== undefined && memberNamed(from, list) !== undefined) {
      throw new Unholdable("has no place in the list of the file");
    }
    return { container: from, rest: name };
  };

  const place = (
    container: Container,
    rest: string,
    value: string | { forms: ReadonlyMap<string, string> },
  ) => {
    const taken = (name: string) => {
      const member = memberNamed(container, name);
      return member !== undefined && !removed.has(member);
    };
    let branch = branches.get(container) ?? new Map();
    branches.set(container, branch);
    const segments = usesDottedNames ? [rest] : rest.split(SEPARATOR);
    const last = segments.pop() ?? "";
    const path: Branch[] = [];
    for (const segment of segments) {
      const next = branch.get(segment);
      if (next !== undefined && !isBranch(next)) {
        throw new Unholdable("belongs to a group whose name is also a text");
      }
      const child: Branch = next ?? new Map();
      path.push(child);
      branch = child;
    }
    const isTop = segments.length === 0;
    if (branch.has(last) || (isTop && taken(last))) {
      throw new Unholdable("is the name of a group, which cannot be a text as well");
    }
    branch = branches.get(container) ?? new Map();
    segments.forEach((segment, index) => {
      const child = path[index] ?? new Map();
      branch.set(segment, child);
      branch = child;
    });
    branch.set(last, value);
  };

  const refuseIncompleteList = (name: string) => {
    for (const list of incomplete) {
      if (name.startsWith(`${list}[`)) {
        throw new Unholdable(`belongs to the list ${list}, which needs a text for every item`);
      }
    }
  };

  const freshMembers = (branch: Branch): [string, FreshValue][] => {
    const members = new Map<string, FreshValue>();
    for (const [name, value] of branch) {
      if (typeof value === "string") members.set(name, value);
      else if (isBranch(value)) members.set(name, { group: freshMembers(value) });
      else if (plurals?.placement === "group") members.set(name, { group: [...value.forms] });
      else for (const [category, text] of value.forms) members.set(name + category, text);
    }
    return hasLists ? withLists(members) : [...members];
  };

  const withLists = (members: Map<string, FreshValue>): [string, FreshValue][] => {
    const lists = new Map<string, Map<number, FreshValue>>();
    for (const [name, value] of members) {
      const [, list, index] = LIST_ITEM.exec(name) ?? [];
      if (list === undefined) continue;
      lists.set(list, (lists.get(list) ?? new Map()).set(Number(index), value));
    }
    if (lists.size === 0) return [...members];
    const joined = new Map<string, FreshValue>();
    for (const [name, value] of members) {
      const list = LIST_ITEM.exec(name)?.[1] ?? "";
      const items = lists.get(list);
      if (items === undefined || members.has(list)) {
        joined.set(name, value);
      } else if (!joined.has(list)) {
        const length = Math.max(...items.keys()) + 1;
        joined.set(list, { list: Array.from({ length }, (_, index) => items.get(index) ?? null) });
      }
    }
    return withLists(joined);
  };

  return {
    entries,
    losses,
    has: (name) => slots.has(name),

    set(name, text): Alteration {
      const slot = slots.get(name);
      if (slot?.kind === "plural") setPlural(slot, text);
      if (slot?.kind === "text") setText(slot, text);
      return undefined;
    },

    add({ name, text }): Alteration {
      const reason = unreadable.get(name);
      if (reason !== undefined) throw new Unholdable(reason);
      if (!usesDottedNames && isNestedTooDeep(name)) {
        throw new Unholdable(`nests more than ${MAX_NAME_DEPTH} levels deep`);
      }
      for (const key of usesDottedNames ? [name] : name.split(SEPARATOR)) dialect.checkKey?.(key);
      refuseIncompleteList(name);
      const source = options.sourceTexts.get(name);
      const isPlural = isBranching(text) || (source !== undefined && isBranching(source));
      const target = locate(base.root, name);
      if ("items" in target) {
        if (plurals !== null && isPlural) throw new Unholdable("is a plural inside a list");
        if (target.shared !== undefined) throw new Unholdable("stands in a shared list");
        appended.set(target, [...(appended.get(target) ?? []), text]);
        return undefined;
      }
      const { container, rest } = target;
      refuseShared(container.kind === "group" ? container : null);
      if (plurals === null || !isPlural) {
        place(container, rest, text);
        return undefined;
      }
      const { forms, ordinal } = formsFor(text, plurals);
      const isOrdinal =
        ordinal || /,\s*selectordinal\s*,/.test(isBranching(text) ? "" : (source ?? ""));
      const all = withEveryCategory(forms, lang, isOrdinal);
      const written = new Map(
        [...all].map(([category, parts]) => [category, plurals.write(parts)]),
      );
      if (plurals.placement === "group") {
        place(container, rest, { forms: written });
        return undefined;
      }
      const suffix = isOrdinal && !rest.endsWith(ORDINAL_ENDING) ? `${ORDINAL_ENDING}_` : "_";
      place(container, rest + suffix, { forms: written });
      return undefined;
    },

    remove(name) {
      const slot = slots.get(name);
      if (slot === undefined) return;
      refuseShared(slot.group);
      if (slot.kind === "plural") {
        if (slot.holder !== null) drop(slot.holder.group, slot.holder.member);
        else for (const { member } of slot.parts.values()) drop(slot.group, member);
        return;
      }
      if (slot.member === null || slot.group === null) {
        throw new Unholdable("is an item of a list, where every item keeps its place");
      }
      drop(slot.group, slot.member);
    },

    finish() {
      for (const [container, branch] of branches) {
        for (const [name, value] of freshMembers(branch)) insert(container, { name, value });
      }
      const pending: Container[] = [...removedFrom.keys()];
      for (let group = pending.shift(); group !== undefined; group = pending.shift()) {
        const holder = parents.get(group);
        const isEmptied =
          group.kind === "group" && group.members.every((member) => removed.has(member));
        if (!isEmptied || holder === undefined || added.has(group)) continue;
        removedFrom.delete(group);
        drop(holder.group, holder.member);
        pending.push(holder.group);
      }
      const groups = new Set<Container>([...removedFrom.keys(), ...added.keys()]);
      const changes = [...groups].map(
        (group): GroupChange => ({
          group,
          removed: removedFrom.get(group) ?? new Set(),
          added: added.get(group) ?? [],
        }),
      );
      return tree.write({ texts, groups: changes, appended });
    },
  };
}
