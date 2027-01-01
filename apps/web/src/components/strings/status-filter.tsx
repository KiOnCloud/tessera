import type { TileStatus } from "@tessera/core/status";
import { useFormats, useText } from "~/hooks/use-text";
import type { TextKey } from "~/i18n/text";
import type { BoardCounts } from "./board-model";

type StatusFilterProps = {
  status: TileStatus | null;
  counts: BoardCounts;
  onPick: (status: TileStatus | null) => void;
};

const OPTIONS: { status: TileStatus | null; label: TextKey; count: keyof BoardCounts }[] = [
  { status: null, label: "status.all", count: "total" },
  { status: "missing", label: "status.missing", count: "missing" },
  { status: "review", label: "status.review", count: "review" },
  { status: "approved", label: "status.approved", count: "approved" },
];

export function StatusFilter({ status, counts, onPick }: StatusFilterProps) {
  const t = useText();
  const { number } = useFormats();
  return (
    <fieldset className="status-filter">
      <legend className="visually-hidden">{t("strings.filterByStatus")}</legend>
      {OPTIONS.map((option) => (
        <button
          key={option.label}
          type="button"
          aria-pressed={option.status === status}
          onClick={() => onPick(option.status)}
        >
          {t(option.label)}
          <span className="status-filter-count">{number(counts[option.count])}</span>
        </button>
      ))}
    </fieldset>
  );
}
