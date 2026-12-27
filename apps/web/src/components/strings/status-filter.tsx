import type { TileStatus } from "@tessera/core/status";
import type { CSSProperties } from "react";
import type { BoardCounts } from "./board-model";

type StatusFilterProps = {
  status: TileStatus | null;
  counts: BoardCounts;
  onPick: (status: TileStatus | null) => void;
};

const OPTIONS: { status: TileStatus | null; label: string; count: keyof BoardCounts }[] = [
  { status: null, label: "All", count: "total" },
  { status: "missing", label: "Missing", count: "missing" },
  { status: "review", label: "To review", count: "review" },
  { status: "approved", label: "Approved", count: "approved" },
];

export function StatusFilter({ status, counts, onPick }: StatusFilterProps) {
  const index = OPTIONS.findIndex((option) => option.status === status);
  return (
    <fieldset className="status-filter" style={{ "--index": index } as CSSProperties}>
      <legend className="visually-hidden">Filter by status</legend>
      <span className="status-filter-thumb" aria-hidden="true" />
      {OPTIONS.map((option) => (
        <button
          key={option.label}
          type="button"
          aria-pressed={option.status === status}
          onClick={() => onPick(option.status)}
        >
          {option.label}
          <span className="status-filter-count">{counts[option.count].toLocaleString("en")}</span>
        </button>
      ))}
    </fieldset>
  );
}
