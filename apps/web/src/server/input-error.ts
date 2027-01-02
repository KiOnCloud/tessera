import type { TextValues } from "~/i18n/text";
import { type Shown, ShownError } from "./shown-error";

export class InputError extends ShownError {
  readonly status = 400;

  constructor(shown: Shown, values?: TextValues) {
    super(shown, values);
    this.name = "InputError";
  }
}
