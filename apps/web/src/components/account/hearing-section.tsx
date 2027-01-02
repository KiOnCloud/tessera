import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { CheckField, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import {
  muteProjectFn,
  saveEmailSettingsFn,
  saveWantsGuideFn,
} from "~/server/functions/notifications";
import type { EmailSettings } from "~/server/repo/notifications";

export type Hearing = {
  emails: EmailSettings;
  guide: boolean | null;
  muted: string[];
  sendsEmail: boolean;
  verified: boolean;
};

type HearingSectionProps = {
  hearing: Hearing;
  projects: readonly { id: string; slug: string; name: string }[];
};

export function HearingSection({ hearing, projects }: HearingSectionProps) {
  const t = useText();
  const router = useRouter();
  const { sendsEmail, verified } = hearing;
  const [saved, setSaved] = useState(false);
  const [picked, setPicked] = useState<Partial<Hearing>>({});
  const { emails, guide, muted } = { ...hearing, ...picked };
  const save = useSubmit(async (next: Partial<Hearing>, change: () => Promise<unknown>) => {
    setSaved(false);
    setPicked(next);
    try {
      await change();
      await router.invalidate();
      setSaved(true);
    } finally {
      setPicked({});
    }
  });
  const saveEmails = (data: EmailSettings) =>
    void save.run({ emails: data }, () => saveEmailSettingsFn({ data }));
  const hear = ({ id, slug }: { id: string; slug: string }, hears: boolean) =>
    void save.run({ muted: hears ? muted.filter((other) => other !== id) : [...muted, id] }, () =>
      muteProjectFn({ data: { slug, muted: !hears } }),
    );

  return (
    <section className="card" aria-labelledby="hearing-heading">
      <h2 id="hearing-heading">{t("hearing.title")}</h2>
      {sendsEmail ? (
        <fieldset className="plain-fieldset" disabled={save.pending}>
          <legend>{t("hearing.emails")}</legend>
          <CheckField
            label={t("hearing.mentions")}
            checked={emails.mentions}
            onChange={(mentions) => saveEmails({ ...emails, mentions })}
          />
          <CheckField
            label={t("hearing.answers")}
            checked={emails.answers}
            onChange={(answers) => saveEmails({ ...emails, answers })}
          />
          {guide === null ? null : (
            <CheckField
              label={t("hearing.guide")}
              checked={guide}
              onChange={(wants) =>
                void save.run({ guide: wants }, () => saveWantsGuideFn({ data: { wants } }))
              }
            />
          )}
          {verified ? null : <p className="note">{t("hearing.verified")}</p>}
        </fieldset>
      ) : (
        <p className="muted">{t("hearing.noEmail")}</p>
      )}
      {projects.length === 0 ? null : (
        <fieldset className="plain-fieldset" disabled={save.pending}>
          <legend>{t("hearing.projects")}</legend>
          {projects.map(({ id, slug, name }) => (
            <CheckField
              key={id}
              label={name}
              checked={!muted.includes(id)}
              onChange={(hears) => hear({ id, slug }, hears)}
            />
          ))}
        </fieldset>
      )}
      <p role="status" className="field-hint">
        {saved ? t("hearing.saved") : ""}
      </p>
      <FormError message={save.error} />
    </section>
  );
}
