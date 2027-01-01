import type { Translate } from "~/i18n/text";
import type { ShownPart, Speaker } from "./repo/comments";

export function speakerName(t: Translate, by: Speaker): string {
  if (by.kind === "key") return t("comments.keyNamed", { name: by.name });
  return by.name ?? t("comments.formerMember");
}

export const spokenText = (t: Translate, parts: readonly ShownPart[]): string =>
  parts
    .map((part) =>
      part.kind === "text" ? part.text : `@${part.name ?? t("comments.formerMember")}`,
    )
    .join("");
