import { parseMessage } from "./message.ts";
import { type Given, type Piece, showMessage, showUnreadable } from "./show-message.ts";
import type { Shown, Store } from "./store.ts";

type Wanted = { namespace: string; key: string; values: Given };

export function piecesOf(
  shown: Shown,
  store: Pick<Store, "timeZone" | "report">,
  { namespace, key, values }: Wanted,
): { pieces: Piece[]; language: string } {
  const found = shown.find(namespace, key);
  if (found === "coming") return { pieces: [], language: shown.language };
  if (found === "missing") return { pieces: [key], language: shown.language };
  const { text, language } = found;
  const message = parseMessage(text);
  if (message === null) store.report(`The ${language} text of ${key} is not a valid message.`);
  const pieces =
    message === null
      ? showUnreadable(text, values)
      : showMessage(message, values, { language, timeZone: store.timeZone() });
  return { pieces, language };
}
