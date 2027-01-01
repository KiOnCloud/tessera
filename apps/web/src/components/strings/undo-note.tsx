import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { undoOperationFn } from "~/server/functions/bulk";
import { describeUndo } from "./bulk-model";

export type DoneOperation = { id: string; message: string; details: readonly string[] };

type UndoNoteProps = {
  slug: string;
  done: DoneOperation;
  onUndone: (message: string) => Promise<unknown>;
  onDismiss: () => void;
};

export function UndoNote({ slug, done, onUndone, onDismiss }: UndoNoteProps) {
  const t = useText();
  const undo = useSubmit(async () => {
    const result = await undoOperationFn({ data: { slug, operationId: done.id } });
    await onUndone(describeUndo(t, result));
  });
  return (
    <div className="undo-note">
      <p role="status">{[done.message, ...done.details].join(" ")}</p>
      <Button className="btn-small" disabled={undo.pending} onClick={() => void undo.run()}>
        {undo.pending ? t("undo.undoing") : t("common.undo")}
      </Button>
      <Button className="btn-small" onClick={onDismiss}>
        {t("undo.dismiss")}
      </Button>
      {undo.error === null ? null : <FormError message={undo.error} />}
    </div>
  );
}
