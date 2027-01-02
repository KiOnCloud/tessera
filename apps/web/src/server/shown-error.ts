import {
  type Locale,
  type Message,
  show,
  type TextKey,
  type TextValues,
  type Untranslated,
} from "~/i18n/text";

export type Shown = TextKey | Untranslated;

export abstract class ShownError extends Error {
  abstract readonly status: number;
  readonly shown: Message | Untranslated;

  constructor(shown: Shown, values: TextValues = {}) {
    const message = typeof shown === "string" ? { key: shown, values } : shown;
    super(show("en", message));
    this.shown = message;
  }

  messageIn(locale: Locale): string {
    return show(locale, this.shown);
  }
}
