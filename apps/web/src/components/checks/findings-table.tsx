import { Link } from "@tanstack/react-router";
import type { CheckFinding } from "@tessera/core/api";
import { nameInProject } from "@tessera/core/namespaces";
import { isConfigurable } from "@tessera/core/qa/index";
import { languageName } from "~/components/strings/language-name";
import { Button } from "~/components/ui/button";
import { useText } from "~/hooks/use-text";

type FindingsTableProps = {
  slug: string;
  findings: readonly CheckFinding[];
  mayTranslate: (lang: string) => boolean;
  mayIgnoreErrors: boolean;
  busy: boolean;
  onFix: (finding: CheckFinding) => void;
  onIgnore: (finding: CheckFinding) => void;
};

export function FindingsTable(props: FindingsTableProps) {
  const t = useText();
  const { slug, findings, mayTranslate, mayIgnoreErrors, busy, onFix, onIgnore } = props;
  return (
    <table className="rows rows-stack">
      <thead>
        <tr>
          <th scope="col">{t("common.translation")}</th>
          <th scope="col">{t("checks.finding")}</th>
          <th scope="col">{t("common.actions")}</th>
        </tr>
      </thead>
      <tbody>
        {findings.map((finding) => {
          const allowed = mayTranslate(finding.lang);
          const named = {
            key: finding.key,
            language: languageName(finding.lang),
            message: finding.message,
          };
          return (
            <tr key={`${finding.keyId} ${finding.lang} ${finding.check} ${finding.detail}`}>
              <th scope="row">
                <Link
                  to="/p/$slug/strings"
                  params={{ slug }}
                  search={{ langs: finding.lang, key: finding.keyId, lang: finding.lang }}
                  className="row-title"
                >
                  {nameInProject({ namespace: finding.namespace, name: finding.key })}
                </Link>
                <span className="finding-text" lang={finding.lang}>
                  {finding.text}
                </span>
                <span className="muted">
                  {languageName(finding.lang)} ·{" "}
                  {finding.status === "approved" ? t("status.approved") : t("status.review")}
                </span>
              </th>
              <td data-label={t("checks.finding")}>
                <span className="level-mark" data-level={finding.level}>
                  {finding.level === "error" ? t("level.error") : t("level.warn")}
                </span>{" "}
                <span className="muted">{t(`check.${finding.check}.label`)}</span>
                <p className="finding-message">{finding.message}</p>
              </td>
              <td>
                <div className="row-actions">
                  {allowed && finding.fixable ? (
                    <Button
                      className="btn-small"
                      disabled={busy}
                      aria-label={t("checks.fixNamed", named)}
                      onClick={() => onFix(finding)}
                    >
                      {t("checks.fix")}
                    </Button>
                  ) : null}
                  {allowed &&
                  isConfigurable(finding.check) &&
                  (finding.level === "warn" || mayIgnoreErrors) ? (
                    <Button
                      className="btn-small"
                      disabled={busy}
                      aria-label={t("checks.ignoreNamed", named)}
                      onClick={() => onIgnore(finding)}
                    >
                      {t("checks.ignore")}
                    </Button>
                  ) : null}
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
