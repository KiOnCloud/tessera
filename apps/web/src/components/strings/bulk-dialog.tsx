import { foldTag, splitTags } from "@tessera/core/tags";
import { useId } from "react";
import { Button } from "~/components/ui/button";
import { Dialog } from "~/components/ui/dialog";
import { FormError } from "~/components/ui/field";
import { type BulkRequest, useBulkPreview, useBulkRun } from "~/hooks/use-bulk-action";
import { BULK_WORDING, type BulkOutcome, skippedLines } from "./bulk-model";
import { languageName } from "./language-name";

type BulkDialogProps = {
  slug: string;
  request: BulkRequest;
  knownTags: readonly string[];
  onClose: () => void;
  onFinished: (outcome: BulkOutcome) => void;
};

export function BulkDialog({ slug, request, knownTags, onClose, onFinished }: BulkDialogProps) {
  const { action, languages } = request;
  const words = BULK_WORDING[action];
  const namesTags = action === "tag" || action === "untag";
  const aboutKeys = namesTags || action === "delete";
  const preview = useBulkPreview(slug, request, !namesTags);
  const run = useBulkRun(slug, request, onFinished);
  const listId = useId();
  const fieldId = useId();
  const stopped = run.data?.stopped ?? run.error?.message ?? null;
  const nothingToDo = !namesTags && preview.data?.changed === 0;

  return (
    <Dialog title={words.title} onClose={onClose}>
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          const typed = String(new FormData(event.currentTarget).get("tags") ?? "");
          run.mutate(splitTags(typed).filter((tag) => foldTag(tag).trim() !== ""));
        }}
      >
        {namesTags ? (
          <div className="field">
            <label htmlFor={fieldId}>Tags</label>
            <input
              id={fieldId}
              name="tags"
              required
              maxLength={1300}
              autoComplete="off"
              list={listId}
              aria-describedby={`${fieldId}-hint`}
            />
            <datalist id={listId}>
              {knownTags.map((tag) => (
                <option key={tag} value={tag} />
              ))}
            </datalist>
            <p id={`${fieldId}-hint`} className="field-hint">
              {words.explains}
            </p>
          </div>
        ) : (
          <div className="bulk-preview" aria-live="polite" aria-busy={preview.isPending}>
            {preview.isPending ? <p className="muted">Counting what would change…</p> : null}
            {preview.data === undefined ? null : (
              <>
                <p className="bulk-preview-count">
                  {nothingToDo ? "Nothing would change." : words.willDo(preview.data.changed)}
                </p>
                {skippedLines(preview.data.skipped).length === 0 ? null : (
                  <ul className="bulk-skipped">
                    {skippedLines(preview.data.skipped).map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}
              </>
            )}
            {aboutKeys ? null : (
              <p className="muted">
                Languages:{" "}
                {languages.map((lang, index) => (
                  <span key={lang} lang={lang}>
                    {index === 0 ? "" : ", "}
                    {languageName(lang)}
                  </span>
                ))}
              </p>
            )}
            <p className="muted">{words.explains}</p>
          </div>
        )}
        <FormError message={preview.error?.message ?? stopped} />
        <div className="dialog-actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            type="submit"
            variant={action === "delete" || action === "clear" ? "danger" : "primary"}
            disabled={run.isPending || nothingToDo || (!namesTags && !preview.isSuccess)}
          >
            {run.isPending ? "Working…" : words.confirm}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
