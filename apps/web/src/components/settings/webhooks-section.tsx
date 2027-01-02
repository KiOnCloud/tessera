import { useQuery, useQueryClient } from "@tanstack/react-query";
import { WEBHOOK_EVENTS } from "@tessera/core/webhooks";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import { RichText } from "~/components/ui/rich-text";
import { useSubmit } from "~/hooks/use-submit";
import { useFormats, useText } from "~/hooks/use-text";
import {
  createWebhookFn,
  deleteWebhookFn,
  listWebhooksFn,
  testWebhookFn,
  updateWebhookFn,
} from "~/server/functions/webhooks";
import type { Webhook } from "~/server/repo/webhooks";
import { deliveriesKey, WebhookDeliveries } from "./webhook-deliveries";
import { type WebhookDraft, WebhookForm } from "./webhook-form";

const NOTHING_YET: WebhookDraft = { url: "", events: WEBHOOK_EVENTS };

function WebhookItem({ slug, webhook }: { slug: string; webhook: Webhook }) {
  const t = useText();
  const { day } = useFormats();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<"nothing" | "edit" | "deliveries" | "delete">("nothing");
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["webhooks", slug] });
  const at = { slug, webhookId: webhook.id };

  const save = async (next: WebhookDraft & { active: boolean }) => {
    await updateWebhookFn({ data: { ...at, ...next } });
    await refresh();
  };
  const turn = useSubmit(async () => {
    await save({ url: webhook.url, events: webhook.events, active: !webhook.active });
  });
  const test = useSubmit(async () => {
    await testWebhookFn({ data: at });
    await queryClient.invalidateQueries({ queryKey: deliveriesKey(slug, webhook.id) });
    setOpen("deliveries");
  });
  const remove = useSubmit(async () => {
    await deleteWebhookFn({ data: at });
    await refresh();
  });
  const toggle = (panel: "edit" | "deliveries") => setOpen(open === panel ? "nothing" : panel);

  return (
    <li className="webhook" aria-label={webhook.url}>
      <p className="webhook-url">
        <code>{webhook.url}</code>
      </p>
      <p className="muted">
        {webhook.active ? t("settings.webhooks.on") : t("settings.webhooks.off")}
        {" · "}
        {t("settings.webhooks.eventCount", { count: webhook.events.length })}
        {" · "}
        {webhook.createdBy === null
          ? day(webhook.createdAt)
          : t("settings.keys.createdBy", { day: day(webhook.createdAt), name: webhook.createdBy })}
      </p>
      {webhook.active && webhook.failures > 0 ? (
        <p role="status" className="webhook-failing">
          {t("settings.webhooks.failing", { count: webhook.failures })}
        </p>
      ) : null}
      <div className="key-reveal-actions">
        <Button aria-expanded={open === "deliveries"} onClick={() => toggle("deliveries")}>
          {t("settings.webhooks.deliveries")}
        </Button>
        {webhook.active ? (
          <Button disabled={test.pending} onClick={() => void test.run()}>
            {t("settings.webhooks.test")}
          </Button>
        ) : null}
        <Button aria-expanded={open === "edit"} onClick={() => toggle("edit")}>
          {t("common.edit")}
        </Button>
        <Button disabled={turn.pending} onClick={() => void turn.run()}>
          {webhook.active ? t("settings.webhooks.turnOff") : t("settings.webhooks.turnOn")}
        </Button>
        {open === "delete" ? (
          <>
            <Button variant="danger" disabled={remove.pending} onClick={() => void remove.run()}>
              {t("settings.webhooks.deleteForGood")}
            </Button>
            <Button onClick={() => setOpen("nothing")}>{t("common.cancel")}</Button>
          </>
        ) : (
          <Button variant="danger" onClick={() => setOpen("delete")}>
            {t("common.delete")}
          </Button>
        )}
      </div>
      <FormError message={test.error ?? turn.error ?? remove.error} />
      {open === "edit" ? (
        <WebhookForm
          start={webhook}
          submit={t("common.save")}
          submitting={t("common.saving")}
          onSubmit={async (draft) => {
            await save({ ...draft, active: webhook.active });
            setOpen("nothing");
          }}
        />
      ) : null}
      {open === "deliveries" ? <WebhookDeliveries slug={slug} webhook={webhook} /> : null}
    </li>
  );
}

export function WebhooksSection({ slug }: { slug: string }) {
  const t = useText();
  const queryClient = useQueryClient();
  const queryKey = ["webhooks", slug];
  const webhooks = useQuery({ queryKey, queryFn: () => listWebhooksFn({ data: { slug } }) });
  const [adding, setAdding] = useState(false);
  const [created, setCreated] = useState<{ url: string; secret: string; copied: boolean } | null>(
    null,
  );
  const copy = useSubmit(async (shown: { url: string; secret: string }) => {
    await navigator.clipboard.writeText(shown.secret);
    setCreated({ ...shown, copied: true });
  });

  return (
    <section className="card" aria-labelledby="webhooks-heading">
      <h2 id="webhooks-heading">{t("settings.webhooks.heading")}</h2>
      <p className="muted">{t("settings.webhooks.about")}</p>

      {created === null ? null : (
        <div className="key-reveal" role="status">
          <p>
            <RichText
              id="settings.webhooks.reveal"
              values={{ url: created.url }}
              parts={{
                strong: (text) => <strong>{text}</strong>,
                code: (text) => <code>{text}</code>,
              }}
            />
          </p>
          <code className="secret" data-testid="new-webhook-secret">
            {created.secret}
          </code>
          <div className="key-reveal-actions">
            <Button variant="primary" onClick={() => void copy.run(created)}>
              {created.copied ? t("common.copied") : t("settings.webhooks.copySecret")}
            </Button>
            <Button onClick={() => setCreated(null)}>{t("settings.keys.saved")}</Button>
          </div>
          <FormError message={copy.error} />
        </div>
      )}

      {webhooks.isPending ? (
        <p className="muted">{t("common.loading")}</p>
      ) : webhooks.isError ? (
        <FormError message={webhooks.error.message} />
      ) : webhooks.data.length === 0 ? (
        <p className="muted">{t("settings.webhooks.none")}</p>
      ) : (
        <ul className="webhooks">
          {webhooks.data.map((webhook) => (
            <WebhookItem key={webhook.id} slug={slug} webhook={webhook} />
          ))}
        </ul>
      )}

      {adding ? (
        <WebhookForm
          start={NOTHING_YET}
          submit={t("settings.webhooks.create")}
          submitting={t("common.creating")}
          cancel={<Button onClick={() => setAdding(false)}>{t("common.cancel")}</Button>}
          onSubmit={async (draft) => {
            const { secret } = await createWebhookFn({ data: { slug, ...draft } });
            setCreated({ url: draft.url, secret, copied: false });
            setAdding(false);
            await queryClient.invalidateQueries({ queryKey });
          }}
        />
      ) : (
        <div className="key-reveal-actions">
          <Button variant="primary" onClick={() => setAdding(true)}>
            {t("settings.webhooks.add")}
          </Button>
        </div>
      )}
    </section>
  );
}
