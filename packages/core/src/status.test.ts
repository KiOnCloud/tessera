import { describe, expect, test } from "vitest";
import { approve, type Cell, saveDraft, sourceChanged, tileStatus } from "./status";

const allowed = { allowed: true, blockingErrors: [] };
const draft: Cell = { text: "Xin chào", status: "review", origin: "human", stale: false };
const approved: Cell = { text: "Xin chào", status: "approved", origin: "human", stale: false };

describe("tile status", () => {
  test("no translation and a blank translation are both missing", () => {
    expect(tileStatus(null)).toBe("missing");
    expect(tileStatus({ ...draft, text: "  " })).toBe("missing");
  });

  test("a translation shows its stored status", () => {
    expect(tileStatus(draft)).toBe("review");
    expect(tileStatus(approved)).toBe("approved");
  });
});

describe("saving a draft", () => {
  test("a missing tile becomes a human draft to review", () => {
    expect(saveDraft(null, "Xin chào")).toEqual({
      ok: true,
      cell: draft,
      history: [{ text: "Xin chào", status: "review", stale: false, origin: "human" }],
    });
  });

  test("an AI draft and an imported draft keep their origin", () => {
    expect(saveDraft(null, "Hallo", "ai")).toMatchObject({ cell: { origin: "ai" } });
    expect(saveDraft(null, "Hallo", "import")).toMatchObject({ cell: { origin: "import" } });
  });

  test("changing an approved translation sends it back to review", () => {
    expect(saveDraft(approved, "Chào bạn")).toMatchObject({
      cell: { text: "Chào bạn", status: "review", stale: false },
      history: [{ status: "review" }],
    });
  });

  test("saving the same text changes nothing and records nothing", () => {
    expect(saveDraft(approved, "Xin chào")).toEqual({ ok: true, cell: approved, history: [] });
    expect(saveDraft(draft, "Xin chào")).toEqual({ ok: true, cell: draft, history: [] });
  });

  test("saving a stale tile again clears the stale flag even with the same text", () => {
    const stale: Cell = { ...draft, stale: true };
    expect(saveDraft(stale, "Xin chào")).toMatchObject({
      cell: { stale: false, status: "review" },
      history: [{ text: "Xin chào" }],
    });
  });

  test("an empty translation is refused", () => {
    expect(saveDraft(draft, "   ")).toEqual({
      ok: false,
      reason: "A translation cannot be empty.",
    });
  });
});

describe("approving", () => {
  test("a draft becomes approved and keeps who wrote it", () => {
    const aiDraft: Cell = { ...draft, origin: "ai" };
    expect(approve(aiDraft, allowed)).toEqual({
      ok: true,
      cell: { ...aiDraft, status: "approved" },
      history: [{ text: "Xin chào", status: "approved", stale: false, origin: "ai" }],
    });
  });

  test("approving with edited text makes the approver the author", () => {
    const aiDraft: Cell = { ...draft, origin: "ai" };
    expect(approve(aiDraft, { ...allowed, text: "Chào bạn" })).toMatchObject({
      cell: { text: "Chào bạn", status: "approved", origin: "human" },
    });
  });

  test("a missing tile can be written and approved in one step", () => {
    expect(approve(null, { ...allowed, text: "Xin chào" })).toMatchObject({ cell: approved });
  });

  test("approving a stale tile clears the stale flag", () => {
    expect(approve({ ...draft, stale: true }, allowed)).toMatchObject({
      cell: { status: "approved", stale: false },
    });
  });

  test("approving what is already approved records nothing", () => {
    expect(approve(approved, allowed)).toEqual({ ok: true, cell: approved, history: [] });
  });

  test("a role that may not approve is refused", () => {
    expect(approve(draft, { allowed: false, blockingErrors: [] })).toEqual({
      ok: false,
      reason: "Your role cannot approve translations in this language.",
    });
  });

  test("an empty translation is refused", () => {
    expect(approve(null, allowed)).toMatchObject({ ok: false });
    expect(approve(draft, { ...allowed, text: " " })).toEqual({
      ok: false,
      reason: "An empty translation cannot be approved.",
    });
  });

  test("blocking check errors are refused with every error", () => {
    expect(
      approve(draft, {
        allowed: true,
        blockingErrors: ["Missing {name}.", "A { is never closed with }."],
      }),
    ).toEqual({ ok: false, reason: "Missing {name}. A { is never closed with }." });
  });
});

describe("changing the source", () => {
  test("an approved translation returns to review and is marked stale", () => {
    expect(sourceChanged(approved)).toEqual({
      ok: true,
      cell: { ...approved, status: "review", stale: true },
      history: [{ text: "Xin chào", status: "review", stale: true, origin: "human" }],
    });
  });

  test("a draft is marked stale", () => {
    expect(sourceChanged(draft)).toMatchObject({ cell: { status: "review", stale: true } });
  });

  test("a tile that is already stale, or missing, records nothing", () => {
    const stale: Cell = { ...draft, stale: true };
    expect(sourceChanged(stale)).toEqual({ ok: true, cell: stale, history: [] });
    expect(sourceChanged(null)).toEqual({ ok: true, cell: null, history: [] });
  });
});
