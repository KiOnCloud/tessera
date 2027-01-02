import { NAMESPACE_MAX_LENGTH } from "@tessera/core/namespaces";
import { foldTag, splitTags } from "@tessera/core/tags";
import { useId } from "react";
import { Button } from "~/components/ui/button";
import { Dialog } from "~/components/ui/dialog";
import { FormError } from "~/components/ui/field";
import { RichText } from "~/components/ui/rich-text";
import { type BulkRequest, useBulkPreview, useBulkRun } from "~/hooks/use-bulk-action";
import { useText } from "~/hooks/use-text";
import type { TextKey } from "~/i18n/text";
import { type BulkAction, type BulkOutcome, skippedLines } from "./bulk-model";
import { languageName } from "./language-name";

type BulkDialogProps = {
  slug: string;
  request: BulkRequest;
  knownTags: readonly string[];
  knownNamespaces: readonly string[];
  onClose: () => void;
  onFinished: (outcome: BulkOutcome) => void;
};

type AskedName = { label: TextKey; field: "tags" | "namespace"; maxLength: number };

const ASKED: Partial<Record<BulkAction, AskedName>> = {
  tag: { label: "keyForm.tags", field: "tags", maxLength: 1300 },
  untag: { label: "keyForm.tags", field: "tags", maxLength: 1300 },
  move: { label: "namespace.label", field: "namespace", maxLength: NAMESPACE_MAX_LENGTH },
};

export function BulkDialog(props: BulkDialogProps) {
  const t = useText();
  const { slug, request, knownTags, knownNamespaces, onClose, onFinished } = props;
  const { action, languages } = request;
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
    <Dialog title={t(`bulk.${action}.title`)} onClose={onClose}>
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
            <label htmlFor={fieldId}>{t(asked.label)}</label>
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
              {t(`bulk.${action}.explains`)}
            </p>
          </div>
        ) : (
          <div className="bulk-preview" aria-live="polite" aria-busy={preview.isPending}>
            {preview.isPending ? <p className="muted">{t("bulk.counting")}</p> : null}
            {preview.data === undefined ? null : (
              <>
                <p className="bulk-preview-count">
                  {nothingToDo
                    ? t("bulk.nothing")
                    : t(`bulk.${action}.willDo`, { count: preview.data.changed })}
                </p>
                {skippedLines(t, preview.data.skipped).length === 0 ? null : (
                  <ul className="bulk-skipped">
                    {skippedLines(t, preview.data.skipped).map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}
              </>
            )}
            {aboutKeys ? null : (
              <p className="muted">
                <RichText
                  id="bulk.languages"
                  parts={{
                    list: () =>
                      languages.map((lang, index) => (
                        <span key={lang} lang={lang}>
                          {index === 0 ? "" : ", "}
                          {languageName(lang)}
                        </span>
                      )),
                  }}
                />
              </p>
            )}
            <p className="muted">{t(`bulk.${action}.explains`)}</p>
          </div>
        )}
        <FormError message={preview.error?.message ?? stopped} />
        <div className="dialog-actions">
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button
            type="submit"
            variant={action === "delete" || action === "clear" ? "danger" : "primary"}
            disabled={run.isPending || nothingToDo || (asked === undefined && !preview.isSuccess)}
          >
            {run.isPending ? t("bulk.working") : t(`bulk.${action}.confirm`)}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
