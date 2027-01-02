import { Fragment, type ReactNode } from "react";
import { useLocale } from "~/hooks/use-text";
import { piecesIn, type TextKey, type TextValues } from "~/i18n/text";

type RichTextProps = {
  id: TextKey;
  values?: TextValues;
  parts: Record<string, (text: string) => ReactNode>;
};

export function RichText({ id, values, parts }: RichTextProps) {
  const pieces = piecesIn(useLocale(), id, values).map((piece, position) => ({
    ...piece,
    position,
  }));
  return pieces.map(({ tag, text, position }) => (
    <Fragment key={position}>{tag === null ? text : (parts[tag]?.(text) ?? text)}</Fragment>
  ));
}
