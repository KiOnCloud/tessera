import { createServerFn } from "@tanstack/react-start";
import { WEBHOOK_EVENTS, type WebhookEventType } from "@tessera/core/webhooks";
import { guardedProject } from "../guard";
import { fields, flag, InputError, idList, oneOf, type ProjectInput, slugOf, text } from "../input";
import { runJobsSoon } from "../jobs/due";
import { webhookSealer } from "../jobs/send-webhook";
import { readOutboundUrl } from "../outbound";
import { platform } from "../platform";
import {
  createWebhook,
  deleteWebhook,
  listDeliveries,
  listWebhooks,
  sendAgain,
  sendTest,
  updateWebhook,
} from "../repo/webhooks";

const webhookIdOf = (input: ProjectInput) => ({
  ...slugOf(input),
  webhookId: text(fields(input).webhookId, "field.webhook", 60),
});

function eventsOf(value: unknown): WebhookEventType[] {
  const chosen = idList(value, "field.events", WEBHOOK_EVENTS.length).map((event) =>
    oneOf(event, WEBHOOK_EVENTS, "field.event"),
  );
  if (chosen.length === 0)
    throw new InputError("input.required", { field: { key: "field.events" } });
  return WEBHOOK_EVENTS.filter((event) => chosen.includes(event));
}

const addressOf = (input: ProjectInput) => ({
  url: readOutboundUrl(
    text(fields(input).url, "field.webhookUrl", 2000),
    platform.env.webhookPrivateHosts,
  ),
  events: eventsOf(fields(input).events),
});

export const listWebhooksFn = createServerFn({ method: "GET" })
  .validator(slugOf)
  .handler(
    guardedProject("webhook.list", async ({ project }) => listWebhooks(platform.db, project)),
  );

export const createWebhookFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => ({ ...slugOf(input), ...addressOf(input) }))
  .handler(
    guardedProject("webhook.update", async ({ data, project, user }) =>
      createWebhook(
        platform.db,
        project,
        data,
        webhookSealer(platform.env.authSecret),
        user.id,
        new Date(),
      ),
    ),
  );

export const updateWebhookFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => ({
    ...webhookIdOf(input),
    ...addressOf(input),
    active: flag(fields(input).active, "field.active"),
  }))
  .handler(
    guardedProject("webhook.update", async ({ data, project }) => {
      await updateWebhook(platform.db, project, data.webhookId, data);
    }),
  );

export const deleteWebhookFn = createServerFn({ method: "POST" })
  .validator(webhookIdOf)
  .handler(
    guardedProject("webhook.update", async ({ data, project }) => {
      await deleteWebhook(platform.db, project, data.webhookId);
    }),
  );

export const testWebhookFn = createServerFn({ method: "POST" })
  .validator(webhookIdOf)
  .handler(
    guardedProject("webhook.update", async ({ data, project }) => {
      await sendTest(platform.db, project, data.webhookId, new Date());
      runJobsSoon();
    }),
  );

export const listDeliveriesFn = createServerFn({ method: "GET" })
  .validator(webhookIdOf)
  .handler(
    guardedProject("webhook.list", async ({ data, project }) =>
      listDeliveries(platform.db, project, data.webhookId),
    ),
  );

export const sendAgainFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => ({
    ...slugOf(input),
    deliveryId: text(fields(input).deliveryId, "field.delivery", 60),
  }))
  .handler(
    guardedProject("webhook.update", async ({ data, project }) => {
      await sendAgain(platform.db, project, data.deliveryId, new Date());
      runJobsSoon();
    }),
  );
