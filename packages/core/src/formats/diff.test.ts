import { describe, expect, test } from "vitest";
import type { Cell } from "../status";
import { diffSource, diffTranslations, type KnownTile } from "./diff";

describe("a source file against the keys of a project", () => {
  const known = [
    { name: "a", sourceText: "A", context: null, live: true },
    { name: "b", sourceText: "B", context: "old note", live: true },
    { name: "gone", sourceText: "Gone", context: null, live: true },
    { name: "deleted", sourceText: "Deleted", context: null, live: false },
  ];

  test("new, changed and absent keys are told apart", () => {
    expect(
      diffSource(
        [
          { name: "a", text: "A" },
          { name: "b", text: "B changed" },
          { name: "new", text: "New" },
          { name: "deleted", text: "Deleted" },
        ],
        known,
      ),
    ).toEqual({
      added: ["new", "deleted"],
      changed: [{ name: "b", before: "B", after: "B changed" }],
      removed: ["gone"],
      contextChanged: [],
      unchanged: 1,
    });
  });

  test("a file without context leaves context alone; a file with context updates it", () => {
    expect(diffSource([{ name: "b", text: "B" }], known).contextChanged).toEqual([]);
    expect(
      diffSource([{ name: "b", text: "B", context: "old note" }], known).contextChanged,
    ).toEqual([]);
    expect(
      diffSource([{ name: "b", text: "B", context: "new note" }], known).contextChanged,
    ).toEqual(["b"]);
  });

  test("the same file twice changes nothing", () => {
    const entries = known
      .filter((key) => key.live)
      .map((key) => ({ name: key.name, text: key.sourceText }));
    expect(diffSource(entries, known)).toEqual({
      added: [],
      changed: [],
      removed: [],
      contextChanged: [],
      unchanged: 3,
    });
  });
});

describe("a translation file against the tiles of one language", () => {
  const cell = (text: string, status: "review" | "approved", stale = false): Cell => ({
    text,
    status,
    origin: "human",
    stale,
  });
  const known = new Map<string, KnownTile>([
    ["missing", { sourceText: "Hello, {name}", cell: null }],
    ["draft", { sourceText: "Pay {amount}", cell: cell("Trả {amount}", "review") }],
    ["done", { sourceText: "Home", cell: cell("Trang chủ", "approved") }],
    ["stale", { sourceText: "Cart", cell: cell("Giỏ", "review", true) }],
  ]);
  const file = [
    { name: "missing", text: "Xin chào, {name}" },
    { name: "draft", text: "Thanh toán {amount}" },
    { name: "done", text: "Trang chủ" },
    { name: "stale", text: "Giỏ" },
    { name: "empty", text: "" },
    { name: "other.app", text: "?" },
  ];
  const withEmpty = new Map(known).set("empty", { sourceText: "Empty", cell: null });

  test("imported to review: new and changed texts become drafts from an import", () => {
    const diff = diffTranslations(file, withEmpty, {
      lang: "vi",
      status: "review",
      syntax: "json",
    });
    expect(diff).toMatchObject({
      added: ["missing"],
      changed: [{ name: "draft", before: "Trả {amount}", after: "Thanh toán {amount}" }],
      statusOnly: ["stale"],
      heldForReview: [],
      unknown: ["other.app"],
      blank: ["empty"],
      unchanged: 1,
    });
    expect(diff.writes.map((write) => [write.name, write.cell.status, write.cell.origin])).toEqual([
      ["missing", "review", "import"],
      ["draft", "review", "import"],
      ["stale", "review", "import"],
    ]);
    expect(diff.writes.every((write) => write.history.length === 1 && !write.cell.stale)).toBe(
      true,
    );
  });

  test("imported as approved: every tile that passes the checks is approved", () => {
    const diff = diffTranslations(file, withEmpty, {
      lang: "vi",
      status: "approved",
      syntax: "json",
    });
    expect(diff).toMatchObject({
      added: ["missing"],
      changed: [{ name: "draft" }],
      statusOnly: ["stale"],
      heldForReview: [],
      unchanged: 1,
    });
    expect(diff.writes.map((write) => [write.name, write.cell.status, write.cell.origin])).toEqual([
      ["missing", "approved", "import"],
      ["draft", "approved", "import"],
      ["stale", "approved", "human"],
    ]);
  });

  test("imported as approved: a text that drops a placeholder is held for review instead", () => {
    const diff = diffTranslations(
      [
        { name: "missing", text: "Xin chào" },
        { name: "draft", text: "Thanh toán {amount}" },
      ],
      known,
      { lang: "vi", status: "approved", syntax: "json" },
    );
    expect(diff.heldForReview).toEqual(["missing"]);
    expect(diff.writes.map((write) => [write.name, write.cell.status])).toEqual([
      ["missing", "review"],
      ["draft", "approved"],
    ]);
  });

  test("the same file twice changes nothing", () => {
    const options = { lang: "vi", status: "approved", syntax: "json" } as const;
    const first = diffTranslations(file, withEmpty, options);
    const after = new Map(withEmpty);
    for (const write of first.writes) {
      const tile = after.get(write.name);
      if (tile) after.set(write.name, { ...tile, cell: write.cell });
    }
    expect(diffTranslations(file, after, options)).toMatchObject({
      added: [],
      changed: [],
      statusOnly: [],
      writes: [],
      unchanged: 4,
    });
  });
});
