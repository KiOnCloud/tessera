import { WEBHOOK_EVENTS, type WebhookEventType } from "@tessera/core/webhooks";
import { type ReactNode, useState } from "react";
import { Button } from "~/components/ui/button";
import { CheckField, Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";

export type WebhookDraft = { url: string; events: readonly WebhookEventType[] };

type WebhookFormProps = {
  start: WebhookDraft;
  submit: string;
  submitting: string;
  cancel?: ReactNode;
  onSubmit: (draft: WebhookDraft) => Promise<void>;
};

export function WebhookForm({ start, submit, submitting, cancel, onSubmit }: WebhookFormProps) {
  const t = useText();
  const [url, setUrl] = useState(start.url);
  const [events, setEvents] = useState(start.events);
  const save = useSubmit(async () => {
    await onSubmit({ url, events });
  });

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
        label={t("settings.webhooks.url")}
        name="url"
        type="url"
        required
        value={url}
        onChange={(event) => setUrl(event.target.value)}
        placeholder={t("settings.webhooks.urlExample")}
      />
      <fieldset className="plain-fieldset webhook-events">
        <legend>{t("settings.webhooks.events")}</legend>
        {WEBHOOK_EVENTS.map((event) => (
          <CheckField
            key={event}
            label={t(`webhookEvent.${event}`)}
            checked={events.includes(event)}
            onChange={(checked) =>
              setEvents(checked ? [...events, event] : events.filter((chosen) => chosen !== event))
            }
          />
        ))}
      </fieldset>
      <div className="key-reveal-actions">
        <Button type="submit" variant="primary" disabled={save.pending || events.length === 0}>
          {save.pending ? submitting : submit}
        </Button>
        {cancel}
      </div>
      <FormError message={save.error} />
    </form>
  );
}
