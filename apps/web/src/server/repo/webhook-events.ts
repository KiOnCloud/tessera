import type { WebhookBody, WebhookEvent } from "@tessera/core/webhooks";
import { type SQL, sql } from "drizzle-orm";
import type { Statement } from "../db/batch";
import { job, webhookDelivery } from "../db/schema";
import type { Db } from "../platform";
import type { Project } from "./projects";

export const DELIVERY_JOB = "webhook.send";

export type Happening = {
  event: WebhookEvent;
  actorId: string | null;
  now: Date;
  changed?: SQL<number>;
  by?: WebhookBody["by"];
  when?: SQL;
};

export function bodyOf(
  target: Project,
  { event, by, now }: { event: WebhookEvent; by: WebhookBody["by"]; now: Date },
): string {
  const body: WebhookBody = {
    ...event,
    timestamp: now.toISOString(),
    project: target.slug,
    by,
  };
  return JSON.stringify(body);
}

export const newEventId = () => `evt_${crypto.randomUUID()}`;

export function announce(
  db: Db,
  target: Project,
  { event, actorId, now, changed, by, when }: Happening,
): Statement[] {
  const eventId = newEventId();
  const at = now.getTime();
  const body = bodyOf(target, { event, by: by ?? (actorId === null ? "api" : "person"), now });
  const written =
    changed === undefined ? sql`${body}` : sql`json_set(${body}, '$.data.changed', ${changed})`;
  const happened = when ?? (changed === undefined ? sql`true` : sql`${changed} > 0`);
  return [
    db.insert(webhookDelivery).select(
      sql`select lower(hex(randomblob(16))), hook.id, ${eventId}, ${event.type}, ${written},
        0, null, null, ${at}, null, null, null
      from webhook hook
      where hook.project_id = ${target.id} and hook.active = 1 and ${happened}
        and exists (select 1 from json_each(hook.events) wanted where wanted.value = ${event.type})`,
    ),
    db.insert(job).select(
      sql`select 'webhook:' || sent.id, ${DELIVERY_JOB}, json_object('deliveryId', sent.id),
        ${at}, 0, null, null, ${at}
      from webhook_delivery sent where sent.event_id = ${eventId}`,
    ),
  ];
}
