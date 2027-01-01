import { untranslated } from "~/i18n/text";
import { cursorOf, InputError } from "./input";

export type NameCursor = { name: string; id: string } | null;

export const isOn = (value: string | null): boolean => value === "1" || value === "true";

export const unreadableCursor = (): InputError =>
  new InputError(
    untranslated("The cursor cannot be read. Pass nextCursor of the previous answer."),
  );

export function readCursor(cursor: string | null): NameCursor {
  if (cursor === null) return null;
  try {
    return cursorOf(JSON.parse(cursor));
  } catch {
    throw unreadableCursor();
  }
}

export const writeCursor = (cursor: NameCursor): string | null =>
  cursor === null ? null : JSON.stringify(cursor);

export const listed = (value: string | null): string[] | undefined =>
  value === null
    ? undefined
    : value
        .split(",")
        .map((entry) => entry.trim())
        .filter((entry) => entry !== "");
