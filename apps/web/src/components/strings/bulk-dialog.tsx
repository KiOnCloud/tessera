import { NAMESPACE_MAX_LENGTH } from "@tessera/core/namespaces";
import { foldTag, splitTags } from "@tessera/core/tags";
import { useId } from "react";
import { Button } from "~/components/ui/button";
import { Dialog } from "~/components/ui/dialog";
import { FormError } from "~/components/ui/field";
import { type BulkRequest, useBulkPreview, useBulkRun } from "~/hooks/use-bulk-action";
import { BULK_WORDING, type BulkAction, type BulkOutcome, skippedLines } from "./bulk-model";
import { languageName } from "./language-name";

type BulkDialogProps = {
  slug: string;
  request: BulkRequest;
  knownTags: readonly string[];
  knownNamespaces: readonly string[];
  onClose: () => void;
  onFinished: (outcome: BulkOutcome) => void;
};

type AskedName = { label: string; field: "tags" | "namespace"; maxLength: number };

const ASKED: Partial<Record<BulkAction, AskedName>> = {
  tag: { label: "Tags", field: "tags", maxLength: 1300 },
  untag: { label: "Tags", field: "tags", maxLength: 1300 },
  move: { label: "Namespace", field: "namespace", maxLength: NAMESPACE_MAX_LENGTH },
};

export function BulkDialog(props: BulkDialogProps) {
  const { slug, request, knownTags, knownNamespaces, onClose, onFinished } = props;
  const { action, languages } = request;
  const words = BULK_WORDING[action];
  const asked = ASKED[action];
  const known = asked?.field === "namespace" ? knownNamespaces : knownTags;
  const aboutKeys = asked !== undefined || action === "delete";
  const preview = useBulkPreview(slug, request, asked === undefined);
  const run = useBulkRun(slug, request, onFinished);
  const listId = useId();
  const fieldId = useId();
  const stopped = run.data?.stopped ?? run.error?.message ?? null;
  const nothingToDo = asked === undefined && preview.data?.changed === 0;

  return (
    <Dialog title={words.title} onClose={onClose}>
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          const typed = String(new FormData(event.currentTarget).get(asked?.field ?? "") ?? "");
          run.mutate(
            asked?.field === "namespace"
              ? { namespace: typed.trim() }
              : { tags: splitTags(typed).filter((tag) => foldTag(tag).trim() !== "") },
          );
        }}
      >
        {asked !== undefined ? (
          <div className="field">
            <label htmlFor={fieldId}>{asked.label}</label>
            <input
              id={fieldId}
              name={asked.field}
              required
              maxLength={asked.maxLength}
              autoComplete="off"
              list={listId}
              aria-describedby={`${fieldId}-hint`}
            />
            <datalist id={listId}>
              {known.map((name) => (
                <option key={name} value={name} />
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
            disabled={run.isPending || nothingToDo || (asked === undefined && !preview.isSuccess)}
          >
            {run.isPending ? "Working…" : words.confirm}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
