import type { ReactNode } from "react";
import { useText } from "~/hooks/use-text";
import type { BoardCounts } from "./board-model";

type CoverageHeaderProps = {
  sourceLanguage: string;
  counts: BoardCounts;
  children: ReactNode;
};

export function CoverageHeader({ sourceLanguage, counts, children }: CoverageHeaderProps) {
  const t = useText();
  return (
    <section className="strings-head" aria-labelledby="strings-title">
      <div className="strings-head-main">
        <p className="eyebrow">{t("strings.sourceLanguage", { language: sourceLanguage })}</p>
        <h2 id="strings-title" className="strings-title">
          {t("strings.approvedOf", { approved: counts.approved, total: counts.total })}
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
