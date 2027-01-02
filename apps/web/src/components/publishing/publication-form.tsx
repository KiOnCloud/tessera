import { holdsEveryLanguage } from "@tessera/core/formats/file-names";
import { FORMAT_IDS, type FormatId } from "@tessera/core/formats/types";
import { type ReactNode, useState } from "react";
import { Button } from "~/components/ui/button";
import { CheckField, Field, FormError, SelectField } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";

const FORMATS = FORMAT_IDS.filter((format) => !holdsEveryLanguage(format));

export type PublicationDraft = {
  name: string;
  format: FormatId;
  languages: string[] | null;
  namespaces: string[] | null;
  tags: string | null;
  onlyApproved: boolean;
  automatic: boolean;
};

type ChoiceProps = {
  legend: string;
  every: string;
  options: readonly string[];
  chosen: string[] | null;
  onChange: (chosen: string[] | null) => void;
};

function Choice({ legend, every, options, chosen, onChange }: ChoiceProps) {
  return (
    <fieldset className="plain-fieldset webhook-events">
      <legend>{legend}</legend>
      <CheckField
        label={every}
        checked={chosen === null}
        onChange={(all) => onChange(all ? null : [...options])}
      />
      {chosen === null
        ? null
        : options.map((option) => (
            <CheckField
              key={option}
              label={option}
              checked={chosen.includes(option)}
              onChange={(picked) =>
                onChange(picked ? [...chosen, option] : chosen.filter((entry) => entry !== option))
              }
            />
          ))}
    </fieldset>
  );
}

type PublicationFormProps = {
  start: PublicationDraft;
  languages: readonly string[];
  namespaces: readonly string[];
  submit: string;
  submitting: string;
  cancel: ReactNode;
  onSubmit: (draft: PublicationDraft) => Promise<void>;
};

export function PublicationForm({
  start,
  languages,
  namespaces,
  submit,
  submitting,
  cancel,
  onSubmit,
}: PublicationFormProps) {
  const t = useText();
  const [draft, setDraft] = useState(start);
  const change = (part: Partial<PublicationDraft>) => setDraft({ ...draft, ...part });
  const save = useSubmit(async () => {
    await onSubmit(draft);
  });
  const isEmpty = draft.languages?.length === 0 || draft.namespaces?.length === 0;

  return (
    <form
      method="post"
      className="stack-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save.run();
      }}
    >
      <Field
        label={t("common.name")}
        name="name"
        required
        maxLength={80}
        value={draft.name}
        onChange={(event) => change({ name: event.target.value })}
        placeholder={t("publishing.nameExample")}
      />
      <SelectField
        label={t("projects.fileFormat")}
        name="format"
        value={draft.format}
        options={FORMATS.map((id) => ({ value: id, label: t(`fileFormat.${id}`) }))}
        onChange={(value) =>
          change({ format: FORMATS.find((format) => format === value) ?? draft.format })
        }
      />
      <Choice
        legend={t("publishing.languages")}
        every={t("publishing.everyLanguage")}
        options={languages}
        chosen={draft.languages}
        onChange={(chosen) => change({ languages: chosen })}
      />
      {namespaces.length > 1 || draft.namespaces !== null ? (
        <Choice
          legend={t("publishing.namespaces")}
          every={t("publishing.everyNamespace")}
          options={[...new Set([...namespaces, ...(draft.namespaces ?? [])])]}
          chosen={draft.namespaces}
          onChange={(chosen) => change({ namespaces: chosen })}
        />
      ) : null}
      <Field
        label={t("publishing.tags")}
        name="tags"
        value={draft.tags ?? ""}
        onChange={(event) => change({ tags: event.target.value || null })}
        hint={t("publishing.tagsHint")}
      />
      <CheckField
        label={t("publishing.automatic")}
        hint={t("publishing.automaticHint")}
        checked={draft.automatic}
        onChange={(automatic) => change({ automatic })}
      />
      <CheckField
        label={t("publishing.withUnread")}
        hint={t("publishing.withUnreadHint")}
        checked={!draft.onlyApproved}
        onChange={(all) => change({ onlyApproved: !all })}
      />
      <div className="key-reveal-actions">
        <Button type="submit" variant="primary" disabled={save.pending || isEmpty}>
          {save.pending ? submitting : submit}
        </Button>
        {cancel}
      </div>
      <FormError message={save.error} />
    </form>
  );
}
