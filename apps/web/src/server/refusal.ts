import type { TextValues } from "~/i18n/text";
import { type Shown, ShownError } from "./shown-error";

export type RefusalStatus = 400 | 402 | 403 | 404 | 409 | 410 | 422 | 429 | 503;

export class Refusal extends ShownError {
  readonly status: RefusalStatus;

  constructor(status: RefusalStatus, shown: Shown, values?: TextValues) {
    super(shown, values);
    this.name = "Refusal";
    this.status = status;
  }
}
