import { Link } from "@tanstack/react-router";
import type { CheckFinding } from "@tessera/core/api";
import { nameInProject } from "@tessera/core/namespaces";
import { CHECK_DESCRIPTIONS, isConfigurable } from "@tessera/core/qa/index";
import { languageName } from "~/components/strings/language-name";
import { Button } from "~/components/ui/button";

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
  const { slug, findings, mayTranslate, mayIgnoreErrors, busy, onFix, onIgnore } = props;
  return (
    <table className="rows rows-stack">
      <thead>
        <tr>
          <th scope="col">Translation</th>
          <th scope="col">Finding</th>
          <th scope="col">Actions</th>
        </tr>
      </thead>
      <tbody>
        {findings.map((finding) => {
          const allowed = mayTranslate(finding.lang);
          const where = `${finding.key} in ${languageName(finding.lang)}`;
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
                  {finding.status === "approved" ? "Approved" : "To review"}
                </span>
              </th>
              <td data-label="Finding">
                <span className="level-mark" data-level={finding.level}>
                  {finding.level === "error" ? "Error" : "Warning"}
                </span>{" "}
                <span className="muted">{CHECK_DESCRIPTIONS[finding.check].label}</span>
                <p className="finding-message">{finding.message}</p>
              </td>
              <td>
                <div className="row-actions">
                  {allowed && finding.fixable ? (
                    <Button
                      className="btn-small"
                      disabled={busy}
                      aria-label={`Fix ${where}: ${finding.message}`}
                      onClick={() => onFix(finding)}
                    >
                      Fix
                    </Button>
                  ) : null}
                  {allowed &&
                  isConfigurable(finding.check) &&
                  (finding.level === "warn" || mayIgnoreErrors) ? (
                    <Button
                      className="btn-small"
                      disabled={busy}
                      aria-label={`Ignore ${where}: ${finding.message}`}
                      onClick={() => onIgnore(finding)}
                    >
                      Ignore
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
