import { type FormEvent, useState } from "react";
import { Button } from "~/components/ui/button";
import { Dialog } from "~/components/ui/dialog";
import { Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";

type ChooseDialogProps = {
  title: string;
  about: string;
  action: string;
  askSeats: { from: number; now: number } | null;
  onConfirm: (seats: number) => Promise<void>;
  onClose: () => void;
};

export function ChooseDialog(props: ChooseDialogProps) {
  const { title, about, action, askSeats, onConfirm, onClose } = props;
  const t = useText();
  const [seats, setSeats] = useState(String(askSeats?.now ?? 1));
  const { run, pending, error } = useSubmit(onConfirm);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(Number(seats));
  };
  return (
    <Dialog title={title} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p>{about}</p>
        {askSeats === null ? null : (
          <Field
            label={t("plan.seats")}
            hint={t("plan.seatsHint", { members: askSeats.from })}
            type="number"
            min={askSeats.from}
            max={1000}
            required
            value={seats}
            onChange={(event) => setSeats(event.target.value)}
          />
        )}
        <FormError message={error} />
        <div className="dialog-actions">
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" disabled={pending}>
            {action}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
