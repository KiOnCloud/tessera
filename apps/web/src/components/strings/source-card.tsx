import { WHOLE_STRING } from "@tessera/core/comments";
import { DEFAULT_NAMESPACE } from "@tessera/core/namespaces";
import type { Mark } from "@tessera/core/qa/index";
import { useText } from "~/hooks/use-text";
import type { StringRow } from "~/server/repo/strings";
import { CommentIcon } from "./icons";
import { MarkedText } from "./marked-text";

type SourceCardProps = {
  row: StringRow;
  marks: readonly Mark[];
  picked: boolean;
  onToggle: ((keyId: string) => void) | null;
};

export function SourceCard({ row, marks, picked, onToggle }: SourceCardProps) {
  const t = useText();
  return (
    <div className="source-card" data-picked={picked}>
      {onToggle === null ? (
        <span className="source-card-key">{row.name}</span>
      ) : (
        <label className="source-card-key source-card-pick">
          <input
            type="checkbox"
            checked={picked}
            aria-label={t("strings.selectKey", { key: row.name })}
            onChange={() => onToggle(row.id)}
          />
          <span>{row.name}</span>
        </label>
      )}
      <span className="source-card-text">
        <MarkedText text={row.sourceText} marks={marks} />
      </span>
      {row.namespace === DEFAULT_NAMESPACE ? null : (
        <span className="source-card-context">
          {t("namespace.of", { namespace: row.namespace })}
        </span>
      )}
      {row.context === null ? null : <span className="source-card-context">{row.context}</span>}
      {row.openThreads[WHOLE_STRING] === undefined ? null : (
        <span className="source-card-comments">
          <CommentIcon />
          {t("comments.open", { count: row.openThreads[WHOLE_STRING] })}
        </span>
      )}
      {row.tags.length === 0 ? null : (
        <ul className="tags" aria-label={t("strings.tagsOf", { key: row.name })}>
          {row.tags.map((tag) => (
            <li key={tag} className="tag">
              {tag}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
