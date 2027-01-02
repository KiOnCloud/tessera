import { useState } from "react";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { Button } from "./button";
import { Dialog } from "./dialog";
import { Field, FormError } from "./field";

type DeleteSectionProps = {
  title: string;
  explanation: string;
  proof: { label: string; hint?: string; type?: "password" };
  onDelete: (typed: string) => Promise<void>;
};

export function DeleteSection({ title, explanation, proof, onDelete }: DeleteSectionProps) {
  const t = useText();
  const [open, setOpen] = useState(false);
  const remove = useSubmit(async (form: HTMLFormElement) => {
    await onDelete(String(new FormData(form).get("proof")));
  });
  return (
    <section className="card card-danger" aria-label={title}>
      <h2>{title}</h2>
      <p className="muted">{explanation}</p>
      <div className="form-actions">
        <Button variant="danger" onClick={() => setOpen(true)}>
          {title}…
        </Button>
      </div>
      {open ? (
        <Dialog title={title} onClose={() => setOpen(false)}>
          <form
            method="post"
            className="stack-form"
            onSubmit={(event) => {
              event.preventDefault();
              void remove.run(event.currentTarget);
            }}
          >
            <p>
              {explanation} {t("common.noUndo")}
            </p>
            <Field
              label={proof.label}
              hint={proof.hint}
              name="proof"
              type={proof.type ?? "text"}
              autoComplete={proof.type === "password" ? "current-password" : "off"}
              required
            />
            <FormError message={remove.error} />
            <div className="dialog-actions">
              <Button onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
              <Button type="submit" variant="danger" disabled={remove.pending}>
                {remove.pending ? t("common.deleting") : title}
              </Button>
            </div>
          </form>
        </Dialog>
      ) : null}
    </section>
  );
}
