import { useState } from "react";
import { useSubmit } from "~/hooks/use-submit";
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
            <p>{explanation} This cannot be undone.</p>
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
              <Button onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" variant="danger" disabled={remove.pending}>
                {remove.pending ? "Deleting…" : title}
              </Button>
            </div>
          </form>
        </Dialog>
      ) : null}
    </section>
  );
}
