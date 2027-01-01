import { splitTags } from "@tessera/core/tags";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Dialog } from "~/components/ui/dialog";
import { Field, FormError, TextAreaField } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import type { Translate } from "~/i18n/text";
import { deleteKeyFn, setKeyTagsFn, updateSourceFn } from "~/server/functions/strings";
import type { StringRow } from "~/server/repo/strings";
import { approvedCount } from "./board-model";
import { wholeNumberOrNull } from "./new-key-dialog";

type SourceEditorProps = {
  slug: string;
  row: StringRow;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
  onDeleted: () => void;
};

function effectOf(t: Translate, row: StringRow): string {
  const approved = approvedCount(row);
  const translations = Object.keys(row.tiles).length;
  if (translations === 0) return t("keyForm.effectNone");
  return approved === 0
    ? t("keyForm.effectNoApproved")
    : t("keyForm.effectBack", { count: approved });
}

export function SourceEditor({ slug, row, onClose, onChanged, onDeleted }: SourceEditorProps) {
  const t = useText();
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
    <Dialog title={t("common.editNamed", { name: row.name })} onClose={onClose}>
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void save.run(new FormData(event.currentTarget));
        }}
      >
        <TextAreaField
          label={t("keyForm.sourceText")}
          name="sourceText"
          required
          rows={3}
          maxLength={10000}
          value={sourceText}
          onChange={(event) => setSourceText(event.target.value)}
        />
        {sourceText === row.sourceText ? null : (
          <p className="note" role="status">
            {effectOf(t, row)}
          </p>
        )}
        <Field
          label={t("keyForm.context")}
          name="context"
          maxLength={1000}
          defaultValue={row.context ?? ""}
          hint={t("keyForm.contextHint")}
        />
        <Field
          label={t("keyForm.maxLength")}
          name="maxLength"
          type="number"
          min={1}
          max={10000}
          defaultValue={row.maxLength ?? ""}
        />
        <Field
          label={t("keyForm.tags")}
          name="tags"
          autoComplete="off"
          maxLength={1300}
          defaultValue={row.tags.join(", ")}
          hint={t("keyForm.tagsHint")}
        />
        <FormError message={save.error ?? remove.error} />
        {confirming ? (
          <div className="dialog-actions">
            <p className="dialog-question">{t("keyForm.deleteQuestion", { key: row.name })}</p>
            <Button onClick={() => setConfirming(false)}>{t("keyForm.keep")}</Button>
            <Button variant="danger" disabled={remove.pending} onClick={() => void remove.run()}>
              {remove.pending ? t("keyForm.deleting") : t("keyForm.delete")}
            </Button>
          </div>
        ) : (
          <div className="dialog-actions">
            <Button variant="danger" className="dialog-aside" onClick={() => setConfirming(true)}>
              {t("keyForm.deleteAsk")}
            </Button>
            <Button onClick={onClose}>{t("common.cancel")}</Button>
            <Button type="submit" variant="primary" disabled={save.pending}>
              {save.pending ? t("common.saving") : t("keyForm.saveSource")}
            </Button>
          </div>
        )}
      </form>
    </Dialog>
  );
}
