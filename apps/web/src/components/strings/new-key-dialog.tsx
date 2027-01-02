import { splitTags } from "@tessera/core/tags";
import { Button } from "~/components/ui/button";
import { Dialog } from "~/components/ui/dialog";
import { Field, FormError, TextAreaField } from "~/components/ui/field";
import { NamespaceField } from "~/components/ui/namespace-field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { createKeyFn } from "~/server/functions/strings";

type NewKeyDialogProps = {
  slug: string;
  namespaces: readonly string[];
  namespace: string | null;
  onClose: () => void;
  onCreated: () => Promise<unknown>;
};

export const wholeNumberOrNull = (value: FormDataEntryValue | null) =>
  value === null || String(value).trim() === "" ? null : Number(value);

export function NewKeyDialog({
  slug,
  namespaces,
  namespace,
  onClose,
  onCreated,
}: NewKeyDialogProps) {
  const t = useText();
  const { run, pending, error } = useSubmit(async (form: FormData) => {
    await createKeyFn({
      data: {
        slug,
        name: String(form.get("name")),
        namespace: String(form.get("namespace") ?? ""),
        sourceText: String(form.get("sourceText")),
        context: String(form.get("context") ?? ""),
        maxLength: wholeNumberOrNull(form.get("maxLength")),
        tags: splitTags(String(form.get("tags") ?? "")),
      },
    });
    await onCreated();
    onClose();
  });

  return (
    <Dialog title={t("strings.newKey")} onClose={onClose}>
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void run(new FormData(event.currentTarget));
        }}
      >
        <Field
          label={t("keyForm.name")}
          name="name"
          required
          maxLength={200}
          autoComplete="off"
          hint={t("keyForm.nameHint")}
        />
        <TextAreaField
          label={t("keyForm.sourceText")}
          name="sourceText"
          required
          rows={3}
          maxLength={10000}
        />
        <Field
          label={t("keyForm.context")}
          name="context"
          maxLength={1000}
          hint={t("keyForm.contextHint")}
        />
        <Field
          label={t("keyForm.maxLength")}
          name="maxLength"
          type="number"
          min={1}
          max={10000}
          hint={t("keyForm.maxLengthHint")}
        />
        <NamespaceField known={namespaces} initial={namespace} />
        <Field
          label={t("keyForm.tags")}
          name="tags"
          autoComplete="off"
          maxLength={1300}
          hint={t("keyForm.tagsHint")}
        />
        <FormError message={error} />
        <div className="dialog-actions">
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? t("common.adding") : t("keyForm.add")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
