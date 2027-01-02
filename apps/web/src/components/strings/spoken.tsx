import { useText } from "~/hooks/use-text";
import type { ShownPart } from "~/server/repo/comments";

type Placed = { part: ShownPart; at: number };

function placed(parts: readonly ShownPart[]): Placed[] {
  let at = 0;
  return parts.map((part) => {
    const here = { part, at };
    at += part.kind === "text" ? part.text.length : 1;
    return here;
  });
}

export function Spoken({ parts }: { parts: readonly ShownPart[] }) {
  const t = useText();
  return placed(parts).map(({ part, at }) =>
    part.kind === "text" ? (
      part.text
    ) : (
      <span key={at} className="comment-person" data-you={part.you}>
        @{part.name ?? t("comments.formerMember")}
      </span>
    ),
  );
}
