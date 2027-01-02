import {
  WEBHOOK_ID_HEADER,
  WEBHOOK_SECRET_MARK,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_TEST,
  WEBHOOK_TIMESTAMP_HEADER,
} from "@tessera/core/webhooks";
import type { DeliveryProblem } from "../db/schema";
import { OutboundFailure, type SendOutbound } from "../outbound";
import {
  type DueDelivery,
  findDueDelivery,
  giveUpDelivery,
  markDelivered,
  markFailed,
  startAttempt,
} from "../repo/webhooks";
import { createSealer, fromBase64, toBase64 } from "../seal";
import type { JobHandler } from "./run";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
export const RETRY_AFTER_MS = [MINUTE_MS, 15 * MINUTE_MS, 3 * HOUR_MS, 20 * HOUR_MS] as const;
const WAITS_AT_MOST_MS = 36 * HOUR_MS;
const HOLD_AFTER_FAILURES = 3;
const LONGEST_HOLD_MS = HOUR_MS;

export const webhookSealer = (secret: string | undefined) => createSealer(secret, "webhook-secret");

export async function signWebhook(
  secret: string,
  message: { id: string; timestamp: string; body: string },
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    fromBase64(secret.slice(WEBHOOK_SECRET_MARK.length)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signed = new TextEncoder().encode(`${message.id}.${message.timestamp}.${message.body}`);
  return `v1,${toBase64(new Uint8Array(await crypto.subtle.sign("HMAC", key, signed)))}`;
}

type Answer =
  | { delivered: true; responseStatus: number }
  | { delivered: false; responseStatus: number | null; problem: DeliveryProblem };

async function attempt(
  sendOutbound: SendOutbound,
  due: DueDelivery,
  secret: string,
  now: Date,
): Promise<Answer> {
  const timestamp = String(Math.floor(now.getTime() / 1000));
  const headers = {
    "content-type": "application/json",
    "user-agent": "Tessera-Webhooks",
    [WEBHOOK_ID_HEADER]: due.eventId,
    [WEBHOOK_TIMESTAMP_HEADER]: timestamp,
    [WEBHOOK_SIGNATURE_HEADER]: await signWebhook(secret, {
      id: due.eventId,
      timestamp,
      body: due.body,
    }),
  };
  try {
    const { status } = await sendOutbound(due.url, { headers, body: due.body });
    return status >= 200 && status < 300
      ? { delivered: true, responseStatus: status }
      : { delivered: false, responseStatus: status, problem: "refused" };
  } catch (error) {
    if (!(error instanceof OutboundFailure)) throw error;
    return { delivered: false, responseStatus: null, problem: error.problem };
  }
}

const holdFor = (failures: number) =>
  failures < HOLD_AFTER_FAILURES
    ? null
    : Math.min(MINUTE_MS * 2 ** (failures - HOLD_AFTER_FAILURES), LONGEST_HOLD_MS);

const latest = (a: Date, b: Date | null) => (b !== null && b > a ? b : a);

export const sendWebhook: JobHandler = async (
  { deliveryId = "" },
  { db, secret: authSecret, sendOutbound, clock },
) => {
  const due = await findDueDelivery(db, deliveryId);
  if (due === null) return "done";
  const now = clock();
  if (!due.active) {
    await giveUpDelivery(db, due, "switched-off", now);
    return "done";
  }
  const onHold = due.type !== WEBHOOK_TEST && due.heldUntil !== null && due.heldUntil > now;
  if (onHold && due.heldUntil !== null) {
    if (now.getTime() - due.createdAt.getTime() < WAITS_AT_MOST_MS) {
      return { againAt: due.heldUntil };
    }
    await giveUpDelivery(db, due, null, now);
    return "done";
  }
  const secret = await webhookSealer(authSecret).open(due.sealedSecret);
  if (secret === null) {
    await giveUpDelivery(db, due, "lost-secret", now);
    return "done";
  }

  await startAttempt(db, due, now);
  const answer = await attempt(sendOutbound, due, secret, now);
  if (answer.delivered) {
    await markDelivered(db, due, answer.responseStatus, clock());
    return "done";
  }
  const wait = due.type === WEBHOOK_TEST ? undefined : RETRY_AFTER_MS[due.attempts];
  const ended = clock();
  const hold = holdFor(due.failures + 1);
  const holdUntil = hold === null ? null : new Date(ended.getTime() + hold);
  await markFailed(db, due, {
    problem: answer.problem,
    responseStatus: answer.responseStatus,
    holdUntil,
    gaveUpAt: wait === undefined ? ended : null,
  });
  return wait === undefined
    ? "done"
    : { againAt: latest(new Date(ended.getTime() + wait), holdUntil) };
};
