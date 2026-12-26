import type { Mark } from "@tessera/core/qa/index";
import type { StringRow } from "~/server/repo/strings";
import { MarkedText } from "./marked-text";

export function SourceCard({ row, marks }: { row: StringRow; marks: readonly Mark[] }) {
  return (
    <div className="source-card">
      <span className="source-card-key">{row.name}</span>
      <span className="source-card-text">
        <MarkedText text={row.sourceText} marks={marks} />
      </span>
      {row.context === null ? null : <span className="source-card-context">{row.context}</span>}
    </div>
  );
}
