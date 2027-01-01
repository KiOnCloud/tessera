import type { Db } from "../platform";
import type { BillingSettings } from "../platform/settings";
import { isSignedByPolar } from "./polar";
import { billingWith, readEvent, receiveEvent } from "./sync";

const LARGEST_EVENT = 1_000_000;

const answer = (status: number, result: string) => Response.json({ result }, { status });

export async function receivePolarEvent(
  request: Request,
  db: Db,
  settings: BillingSettings | null,
  ask?: typeof fetch,
  clock: () => Date = () => new Date(),
): Promise<Response> {
  if (settings === null) return answer(404, "not found");
  if (Number(request.headers.get("content-length") ?? 0) > LARGEST_EVENT) {
    return answer(413, "too large");
  }
  const body = await request.text();
  if (!(await isSignedByPolar(settings.polar, request.headers, body, clock()))) {
    return answer(403, "the signature is not right");
  }
  const event = readEvent(request.headers.get("webhook-id") ?? "", body);
  if (event === null) return answer(202, "ignored");
  try {
    return answer(200, await receiveEvent(billingWith(db, settings, ask), event, clock));
  } catch (error) {
    console.error("an event from Polar failed", error instanceof Error ? error.name : "unknown");
    return answer(503, "try again");
  }
}
