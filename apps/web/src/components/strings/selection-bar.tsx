import { isReview, KEY_ACTIONS, TILE_ACTIONS } from "@tessera/core/bulk";
import { Button } from "~/components/ui/button";
import { useText } from "~/hooks/use-text";
import {
  type BoardSelection,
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
  const t = useText();
  const { selection, mayTranslate, mayReview, canManage, onSelectAll, onClear, onPick } = props;
  if (isEmptySelection(selection)) return null;
  const actions: readonly BulkAction[] = [
    ...(mayTranslate ? TILE_ACTIONS.filter((action) => mayReview || !isReview(action)) : []),
    ...(canManage ? KEY_ACTIONS : []),
  ];
  return (
    <section className="selection-bar" aria-label={t("strings.selectedKeys")}>
      <p className="selection-title" role="status">
        {selectionTitle(t, selection)}
      </p>
      {selection.kind === "all" ? null : (
        <Button className="btn-small" onClick={onSelectAll}>
          {t("strings.selectEvery")}
        </Button>
      )}
      <Button className="btn-small" onClick={onClear}>
        {t("strings.clearSelection")}
      </Button>
      <span className="selection-actions">
        {actions.map((action) => (
          <Button
            key={action}
            className="btn-small"
            variant={action === "delete" ? "danger" : undefined}
            onClick={() => onPick(action)}
          >
            {t(`bulk.${action}.button`)}
          </Button>
        ))}
      </span>
    </section>
  );
}
