import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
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
  const undo = useSubmit(async () => {
    const result = await undoOperationFn({ data: { slug, operationId: done.id } });
    await onUndone(describeUndo(result));
  });
  return (
    <div className="undo-note">
      <p role="status">{[done.message, ...done.details].join(" ")}</p>
      <Button className="btn-small" disabled={undo.pending} onClick={() => void undo.run()}>
        {undo.pending ? "Undoing…" : "Undo"}
      </Button>
      <Button className="btn-small" onClick={onDismiss}>
        Dismiss
      </Button>
      {undo.error === null ? null : <FormError message={undo.error} />}
    </div>
  );
}
