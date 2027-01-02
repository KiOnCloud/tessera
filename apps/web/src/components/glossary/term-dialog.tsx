import type { GlossaryKind } from "@tessera/core/qa/index";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Dialog } from "~/components/ui/dialog";
import { Field, FormError, SelectField } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { createTermFn, updateTermFn } from "~/server/functions/glossary";
import type { GlossaryEntry } from "~/server/repo/glossary";

type TermDialogProps = {
  slug: string;
  languages: readonly string[];
  entry: GlossaryEntry | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
};

const RULES: readonly GlossaryKind[] = ["keep", "translate"];

const translationField = (lang: string) => `translation:${lang}`;

export function TermDialog({ slug, languages, entry, onClose, onSaved }: TermDialogProps) {
  const t = useText();
  const [kind, setKind] = useState<string>(entry?.kind ?? "keep");
  const { run, pending, error } = useSubmit(async (form: FormData) => {
    const term = {
      term: String(form.get("term")),
      kind,
      caseSensitive: form.get("caseSensitive") === "on",
      note: String(form.get("note") ?? ""),
      translations: Object.fromEntries(
        languages.map((lang) => [lang, String(form.get(translationField(lang)) ?? "")]),
      ),
    };
    if (entry === null) {
      await createTermFn({ data: { slug, ...term } });
    } else {
      await updateTermFn({ data: { slug, termId: entry.id, ...term } });
    }
    await onSaved();
    onClose();
  });

  return (
    <Dialog
      title={entry === null ? t("glossary.addTitle") : t("common.editNamed", { name: entry.term })}
      onClose={onClose}
    >
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void run(new FormData(event.currentTarget));
        }}
      >
        <Field
          label={t("glossary.term")}
          name="term"
          required
          maxLength={200}
          defaultValue={entry?.term}
          hint={t("glossary.termHint")}
        />
        <SelectField
          label={t("glossary.rule")}
          name="kind"
          defaultValue={kind}
          options={RULES.map((rule) => ({ value: rule, label: t(`glossary.${rule}`) }))}
          onChange={setKind}
        />
        {kind === "translate"
          ? languages.map((lang) => (
              <Field
                key={lang}
                label={t("glossary.translationIn", { lang })}
                name={translationField(lang)}
                maxLength={500}
                defaultValue={entry?.translations[lang]}
              />
            ))
          : null}
        <label className="check">
          <input
            type="checkbox"
            className="check-box"
            name="caseSensitive"
            defaultChecked={entry?.caseSensitive ?? false}
          />
          {t("glossary.matchCase")}
        </label>
        <Field
          label={t("glossary.note")}
          name="note"
          maxLength={500}
          defaultValue={entry?.note ?? ""}
        />
        <FormError message={error} />
        <div className="dialog-actions">
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? t("common.saving") : t("glossary.saveTerm")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
