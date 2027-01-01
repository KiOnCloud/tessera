import { splitTags } from "@tessera/core/tags";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Dialog } from "~/components/ui/dialog";
import { Field, FormError, TextAreaField } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { deleteKeyFn, setKeyTagsFn, updateSourceFn } from "~/server/functions/strings";
import type { StringRow } from "~/server/repo/strings";
import { approvedCount } from "./board-model";
import { TAGS_HINT, wholeNumberOrNull } from "./new-key-dialog";

type SourceEditorProps = {
  slug: string;
  row: StringRow;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
  onDeleted: () => void;
};

function effectOf(row: StringRow): string {
  const approved = approvedCount(row);
  const translations = Object.keys(row.tiles).length;
  if (translations === 0) return "This key has no translation yet, so nothing else changes.";
  const back =
    approved === 0
      ? "No approved translation is affected."
      : `${approved} approved ${approved === 1 ? "translation goes" : "translations go"} back to To review.`;
  return `${back} Every translation of this key is marked Stale.`;
}

export function SourceEditor({ slug, row, onClose, onChanged, onDeleted }: SourceEditorProps) {
  const [sourceText, setSourceText] = useState(row.sourceText);
  const [confirming, setConfirming] = useState(false);
  const save = useSubmit(async (form: FormData) => {
    await updateSourceFn({
      data: {
        slug,
        keyId: row.id,
        sourceText,
        context: String(form.get("context") ?? ""),
        maxLength: wholeNumberOrNull(form.get("maxLength")),
      },
    });
    const tags = String(form.get("tags") ?? "");
    if (tags !== row.tags.join(", ")) {
      await setKeyTagsFn({ data: { slug, keyId: row.id, tags: splitTags(tags) } });
    }
    await onChanged();
    onClose();
  });
  const remove = useSubmit(async () => {
    await deleteKeyFn({ data: { slug, keyId: row.id } });
    onDeleted();
    await onChanged();
    onClose();
  });

  return (
    <Dialog title={`Edit ${row.name}`} onClose={onClose}>
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void save.run(new FormData(event.currentTarget));
        }}
      >
        <TextAreaField
          label="Source text"
          name="sourceText"
          required
          rows={3}
          maxLength={10000}
          value={sourceText}
          onChange={(event) => setSourceText(event.target.value)}
        />
        {sourceText === row.sourceText ? null : (
          <p className="note" role="status">
            {effectOf(row)}
          </p>
        )}
        <Field
          label="Context"
          name="context"
          maxLength={1000}
          defaultValue={row.context ?? ""}
          hint="Where the string appears. Translators see this note."
        />
        <Field
          label="Maximum length"
          name="maxLength"
          type="number"
          min={1}
          max={10000}
          defaultValue={row.maxLength ?? ""}
        />
        <Field
          label="Tags"
          name="tags"
          autoComplete="off"
          maxLength={1300}
          defaultValue={row.tags.join(", ")}
          hint={TAGS_HINT}
        />
        <FormError message={save.error ?? remove.error} />
        {confirming ? (
          <div className="dialog-actions">
            <p className="dialog-question">
              Delete {row.name}? Its translations leave the board and every export. You can restore
              it in Activity.
            </p>
            <Button onClick={() => setConfirming(false)}>Keep key</Button>
            <Button variant="danger" disabled={remove.pending} onClick={() => void remove.run()}>
              {remove.pending ? "Deleting…" : "Delete key"}
            </Button>
          </div>
        ) : (
          <div className="dialog-actions">
            <Button variant="danger" className="dialog-aside" onClick={() => setConfirming(true)}>
              Delete key…
            </Button>
            <Button onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={save.pending}>
              {save.pending ? "Saving…" : "Save source"}
            </Button>
          </div>
        )}
      </form>
    </Dialog>
  );
}
