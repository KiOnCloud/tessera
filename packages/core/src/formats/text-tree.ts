export type TreeMember = { name: string; value: TreeNode; inherited?: boolean };

export type TreeNode =
  | { kind: "text"; text: string }
  | { kind: "empty" }
  | { kind: "other"; why: string }
  | { kind: "group"; members: TreeMember[]; shared?: string }
  | { kind: "list"; items: TreeNode[]; shared?: string };

export type GroupNode = Extract<TreeNode, { kind: "group" }>;
export type ListNode = Extract<TreeNode, { kind: "list" }>;

export type FreshValue =
  | string
  | null
  | { group: readonly (readonly [name: string, value: FreshValue])[] }
  | { list: readonly FreshValue[] };

export type Insertion = { name: string; value: FreshValue; after?: TreeMember };

export type GroupChange = {
  group: GroupNode | Extract<TreeNode, { kind: "empty" }>;
  removed: ReadonlySet<TreeMember>;
  added: readonly Insertion[];
};

export type TreeChanges = {
  texts: ReadonlyMap<TreeNode, string>;
  groups: readonly GroupChange[];
  appended: ReadonlyMap<ListNode, readonly FreshValue[]>;
};

export type TextTree = {
  root: GroupNode;
  write(changes: TreeChanges): string;
};
