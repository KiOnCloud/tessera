export const TRANSLATION_STATUSES = ["review", "approved"] as const;
export type TranslationStatus = (typeof TRANSLATION_STATUSES)[number];

export const ORIGINS = ["human", "ai", "import", "memory"] as const;
export type Origin = (typeof ORIGINS)[number];

export type Translation = {
  text: string;
  status: TranslationStatus;
  origin: Origin;
  stale: boolean;
};

export type Cell = Translation | null;
export const TILE_STATUSES = ["missing", ...TRANSLATION_STATUSES] as const;
export type TileStatus = (typeof TILE_STATUSES)[number];
export type HistoryEntry = {
  text: string;
  status: TranslationStatus;
  origin: Origin;
  stale: boolean;
};

export type Transition =
  { ok: true; cell: Cell; history: HistoryEntry[] } | { ok: false; reason: string };

export type ApprovalRequest = {
  text?: string;
  origin?: Origin;
  allowed: boolean;
  blockingErrors: readonly string[];
};

const isBlank = (text: string) => text.trim() === "";

const sameTranslation = (a: Cell, b: Translation) =>
  a !== null &&
  a.text === b.text &&
  a.status === b.status &&
  a.origin === b.origin &&
  a.stale === b.stale;

function moveTo(current: Cell, next: Translation): Transition {
  if (sameTranslation(current, next)) {
    return { ok: true, cell: current, history: [] };
  }
  return {
    ok: true,
    cell: next,
    history: [{ text: next.text, status: next.status, origin: next.origin, stale: next.stale }],
  };
}

export function tileStatus(cell: Cell): TileStatus {
  return cell === null || isBlank(cell.text) ? "missing" : cell.status;
}

export function saveDraft(current: Cell, text: string, origin: Origin = "human"): Transition {
  if (isBlank(text)) {
    return { ok: false, reason: "A translation cannot be empty." };
  }
  if (current !== null && current.text === text && !current.stale) {
    return { ok: true, cell: current, history: [] };
  }
  return moveTo(current, { text, status: "review", origin, stale: false });
}

export function approve(current: Cell, request: ApprovalRequest): Transition {
  if (!request.allowed) {
    return { ok: false, reason: "Your role cannot approve translations in this language." };
  }
  const text = request.text ?? current?.text ?? "";
  if (isBlank(text)) {
    return { ok: false, reason: "An empty translation cannot be approved." };
  }
  if (request.blockingErrors.length > 0) {
    return { ok: false, reason: request.blockingErrors.join(" ") };
  }
  const origin =
    current !== null && current.text === text ? current.origin : (request.origin ?? "human");
  return moveTo(current, { text, status: "approved", origin, stale: false });
}

export function sendBackToReview(current: Cell): Transition {
  if (current === null || current.status === "review") {
    return { ok: true, cell: current, history: [] };
  }
  return moveTo(current, { ...current, status: "review" });
}

export function clearTranslation(current: Cell): Transition {
  if (current === null) return { ok: true, cell: null, history: [] };
  return {
    ok: true,
    cell: null,
    history: [{ text: "", status: "review", origin: "human", stale: false }],
  };
}

export function sourceChanged(current: Cell): Transition {
  if (current === null) {
    return { ok: true, cell: null, history: [] };
  }
  return moveTo(current, { ...current, status: "review", stale: true });
}
