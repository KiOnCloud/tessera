import { isReview, KEY_ACTIONS, TILE_ACTIONS } from "@tessera/core/bulk";
import { Button } from "~/components/ui/button";
import {
  type BoardSelection,
  BULK_WORDING,
  type BulkAction,
  isEmptySelection,
  selectionTitle,
} from "./bulk-model";

type SelectionBarProps = {
  selection: BoardSelection;
  mayTranslate: boolean;
  mayReview: boolean;
  canManage: boolean;
  onSelectAll: () => void;
  onClear: () => void;
  onPick: (action: BulkAction) => void;
};

export function SelectionBar(props: SelectionBarProps) {
  const { selection, mayTranslate, mayReview, canManage, onSelectAll, onClear, onPick } = props;
  if (isEmptySelection(selection)) return null;
  const actions: readonly BulkAction[] = [
    ...(mayTranslate ? TILE_ACTIONS.filter((action) => mayReview || !isReview(action)) : []),
    ...(canManage ? KEY_ACTIONS : []),
  ];
  return (
    <section className="selection-bar" aria-label="Selected keys">
      <p className="selection-title" role="status">
        {selectionTitle(selection)}
      </p>
      {selection.kind === "all" ? null : (
        <Button className="btn-small" onClick={onSelectAll}>
          Select every match
        </Button>
      )}
      <Button className="btn-small" onClick={onClear}>
        Clear selection
      </Button>
      <span className="selection-actions">
        {actions.map((action) => (
          <Button
            key={action}
            className="btn-small"
            variant={action === "delete" ? "danger" : undefined}
            onClick={() => onPick(action)}
          >
            {BULK_WORDING[action].button}
          </Button>
        ))}
      </span>
    </section>
  );
}
