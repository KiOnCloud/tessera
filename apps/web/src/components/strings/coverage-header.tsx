import type { ReactNode } from "react";
import type { BoardCounts } from "./board-model";

type CoverageHeaderProps = {
  sourceLanguage: string;
  counts: BoardCounts;
  children: ReactNode;
};

const count = (value: number) => value.toLocaleString("en");

export function CoverageHeader({ sourceLanguage, counts, children }: CoverageHeaderProps) {
  return (
    <section className="strings-head" aria-labelledby="strings-title">
      <div className="strings-head-main">
        <p className="eyebrow">Strings · source {sourceLanguage}</p>
        <h2 id="strings-title" className="strings-title">
          {count(counts.approved)} of {count(counts.total)} translations approved
        </h2>
        <div className="progress-bar" aria-hidden="true">
          <span className="progress-approved" style={{ flexGrow: counts.approved }} />
          <span className="progress-review" style={{ flexGrow: counts.review }} />
          <span className="progress-missing" style={{ flexGrow: counts.missing }} />
        </div>
      </div>
      {children}
    </section>
  );
}
