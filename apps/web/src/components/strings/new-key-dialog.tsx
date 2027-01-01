import { splitTags } from "@tessera/core/tags";
import { Button } from "~/components/ui/button";
import { Dialog } from "~/components/ui/dialog";
import { Field, FormError, TextAreaField } from "~/components/ui/field";
import { NamespaceField } from "~/components/ui/namespace-field";
import { useSubmit } from "~/hooks/use-submit";
import { createKeyFn } from "~/server/functions/strings";

type NewKeyDialogProps = {
  slug: string;
  namespaces: readonly string[];
  namespace: string | null;
  onClose: () => void;
  onCreated: () => Promise<unknown>;
};

export const TAGS_HINT = "Optional. Separate tags with a comma, such as ios, release-2.";

export const wholeNumberOrNull = (value: FormDataEntryValue | null) =>
  value === null || String(value).trim() === "" ? null : Number(value);

export function NewKeyDialog({
  slug,
  namespaces,
  namespace,
  onClose,
  onCreated,
}: NewKeyDialogProps) {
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
    <Dialog title="New key" onClose={onClose}>
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void run(new FormData(event.currentTarget));
        }}
      >
        <Field
          label="Key name"
          name="name"
          required
          maxLength={200}
          autoComplete="off"
          hint="The name your code uses, such as checkout.pay."
        />
        <TextAreaField label="Source text" name="sourceText" required rows={3} maxLength={10000} />
        <Field
          label="Context"
          name="context"
          maxLength={1000}
          hint="Where the string appears. Translators see this note."
        />
        <Field
          label="Maximum length"
          name="maxLength"
          type="number"
          min={1}
          max={10000}
          hint="Optional. A longer translation gets a warning."
        />
        <NamespaceField known={namespaces} initial={namespace} />
        <Field label="Tags" name="tags" autoComplete="off" maxLength={1300} hint={TAGS_HINT} />
        <FormError message={error} />
        <div className="dialog-actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? "Adding…" : "Add key"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
