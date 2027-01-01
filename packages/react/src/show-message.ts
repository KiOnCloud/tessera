import { formatDate, formatNumber, type Place, pluralForm } from "./intl.ts";
import { type Choice, isChoice, type Message, type Placeholder } from "./message.ts";

export type Given = Readonly<Record<string, unknown>>;
export type Piece = string | { value: unknown };

const slot = (name: string) => `{${name}}`;
const valueIn = (values: Given, name: string): unknown =>
  Object.hasOwn(values, name) ? values[name] : undefined;

function numberOf(value: unknown): number | bigint | null {
  if (typeof value === "bigint") return value;
  if (value === null || value === "" || typeof value === "boolean") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function dateOf(value: unknown): Date | null {
  if (!(value instanceof Date || typeof value === "number" || typeof value === "string")) {
    return null;
  }
  const date = new Date(value);
  return value === "" || Number.isNaN(date.getTime()) ? null : date;
}

function placed({ is, name, style }: Placeholder, values: Given, place: Place): Piece {
  const value = valueIn(values, name);
  if (value === undefined) return slot(name);
  if (is === "number") {
    const number = numberOf(value);
    if (number !== null) return formatNumber(number, style, place);
  }
  if (is === "date" || is === "time") {
    const date = dateOf(value);
    if (date !== null) return formatDate(date, is, style, place);
  }
  return { value };
}

function chosen(
  { is, name, offset, cases }: Choice,
  values: Given,
  place: Place,
  count: string,
): Piece[] {
  const value = valueIn(values, name);
  const other = cases.get("other") ?? [];
  if (is === "select") return showMessage(cases.get(String(value)) ?? other, values, place, count);
  const given = numberOf(value);
  if (given === null) return showMessage(other, values, place, slot(name));
  const number = Number(given);
  const type = is === "plural" ? "cardinal" : "ordinal";
  const form = cases.get(`=${number}`) ?? cases.get(pluralForm(number - offset, type, place));
  const shown = formatNumber(number - offset, "", place);
  return showMessage(form ?? other, values, place, shown);
}

export function showMessage(message: Message, values: Given, place: Place, count = "#"): Piece[] {
  return message.flatMap((part) => {
    if (typeof part === "string") return [part];
    if (isChoice(part)) return chosen(part, values, place, count);
    return part.is === "count" ? [count] : [placed(part, values, place)];
  });
}

export const showUnreadable = (text: string, values: Given): Piece[] =>
  text.split(/(\{\s*[\w.-]+\s*\})/).map((part) => {
    const name = /^\{\s*([\w.-]+)\s*\}$/.exec(part)?.[1];
    return name !== undefined && Object.hasOwn(values, name) ? { value: values[name] } : part;
  });

export const asText = (pieces: readonly Piece[]): string =>
  pieces.map((piece) => (typeof piece === "string" ? piece : String(piece.value ?? ""))).join("");
