import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import type { CheckFinding } from "@tessera/core/api";
import { nameInProject } from "@tessera/core/namespaces";
import { CHECK_DESCRIPTIONS, CHECK_IDS } from "@tessera/core/qa/index";
import { useState } from "react";
import { type FindingFilter, useFindings, useIgnored } from "~/components/checks/checks-data";
import { FindingsTable } from "~/components/checks/findings-table";
import { LevelSettings } from "~/components/checks/level-settings";
import { languageName } from "~/components/strings/language-name";
import { type DoneOperation, UndoNote } from "~/components/strings/undo-note";
import { Button } from "~/components/ui/button";
import { FormError, SelectField } from "~/components/ui/field";
import { useIgnoreFinding } from "~/hooks/use-ignore-finding";
import { useSubmit } from "~/hooks/use-submit";
import { can, mayTranslate } from "~/server/authz";
import { changeTilesFn } from "~/server/functions/bulk";

const projectRoute = getRouteApi("/_app/p/$slug");
const appRoute = getRouteApi("/_app");
const ANY = "";
const KEYS_PER_FIX = 500;

export const Route = createFileRoute("/_app/p/$slug/checks")({ component: ChecksPage });

const counted = (count: number, one: string, many: string) =>
  `${count.toLocaleString("en")} ${count === 1 ? one : many}`;

function ChecksPage() {
  const { project, canManage } = projectRoute.useLoaderData();
  const { app } = appRoute.useRouteContext();
  const active = app.active;
  const slug = project.slug;
  const allowed = (lang: string) => active !== null && mayTranslate(active, lang);
  const mine = project.languages.filter(allowed);
  const [lang, setLang] = useState(ANY);
  const [check, setCheck] = useState(ANY);
  const [level, setLevel] = useState(ANY);
  const [done, setDone] = useState<DoneOperation | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const filter: FindingFilter = {
    languages: lang === ANY ? (mine.length > 0 ? mine : project.languages) : [lang],
    check: CHECK_IDS.find((id) => id === check) ?? null,
    level: level === "error" || level === "warn" ? level : null,
  };
  const found = useFindings(slug, filter);
  const ignored = useIgnored(slug);
  const ignoring = useIgnoreFinding(slug);
  const findings = found.data?.pages.flatMap((page) => page.findings) ?? [];
  const checked = found.data?.pages.reduce((sum, page) => sum + page.checked, 0) ?? 0;

  const fix = useSubmit(async (chosen: readonly CheckFinding[]) => {
    setMessage(null);
    const operationId = crypto.randomUUID();
    const { changed } = await changeTilesFn({
      data: {
        slug,
        operationId,
        action: "fix",
        dryRun: false,
        selection: {
          keyIds: [...new Set(chosen.map((finding) => finding.keyId))].slice(0, KEYS_PER_FIX),
        },
        languages: [...new Set(chosen.map((finding) => finding.lang))],
        checks: [...new Set(chosen.map((finding) => finding.check))],
      },
    });
    const text = `${counted(changed, "translation", "translations")} corrected.`;
    setDone(changed === 0 ? null : { id: operationId, message: text, details: [] });
    if (changed === 0) setMessage("Nothing was corrected. The text changed in the meantime.");
    await found.refetch();
  });
  const fixable = findings.filter(
    (finding) => finding.fixable && finding.check !== "capitalization" && allowed(finding.lang),
  );
  const busy = fix.pending || ignoring.isPending;

  return (
    <>
      <section className="card" aria-labelledby="findings-heading">
        <h2 id="findings-heading">Findings</h2>
        <div className="filters">
          <SelectField
            label="Language"
            name="lang"
            value={lang}
            onChange={setLang}
            options={[
              {
                value: ANY,
                label: active?.role === "translator" ? "Your languages" : "Every language",
              },
              ...project.languages.map((entry) => ({ value: entry, label: languageName(entry) })),
            ]}
          />
          <SelectField
            label="Check"
            name="check"
            value={check}
            onChange={setCheck}
            options={[
              { value: ANY, label: "Every check" },
              ...CHECK_IDS.map((id) => ({ value: id, label: CHECK_DESCRIPTIONS[id].label })),
            ]}
          />
          <SelectField
            label="Level"
            name="level"
            value={level}
            onChange={setLevel}
            options={[
              { value: ANY, label: "Errors and warnings" },
              { value: "error", label: "Errors" },
              { value: "warn", label: "Warnings" },
            ]}
          />
        </div>
        <div className="finding-summary">
          <p role="status">
            {found.isPending
              ? "Checking…"
              : `${counted(findings.length, "finding", "findings")} in ${counted(checked, "translation", "translations")} checked${found.hasNextPage ? " so far" : ""}.`}
          </p>
          {check !== ANY && fixable.length > 0 ? (
            <Button disabled={busy} onClick={() => void fix.run(fixable)}>
              Fix all {fixable.length}
            </Button>
          ) : null}
        </div>
        {done === null ? null : (
          <UndoNote
            slug={slug}
            done={done}
            onDismiss={() => setDone(null)}
            onUndone={async (text) => {
              setDone(null);
              setMessage(text);
              await found.refetch();
            }}
          />
        )}
        {message === null ? null : <p className="muted">{message}</p>}
        <FormError message={fix.error ?? ignoring.error?.message ?? found.error?.message ?? null} />
        {findings.length === 0 ? null : (
          <FindingsTable
            slug={slug}
            findings={findings}
            mayTranslate={allowed}
            mayIgnoreErrors={active !== null && can(active.role, "check.update")}
            busy={busy}
            onFix={(finding) => void fix.run([finding])}
            onIgnore={({ keyId, lang: of, check: id, detail }) =>
              ignoring.mutate({ keyId, lang: of, check: id, detail, ignored: true })
            }
          />
        )}
        {found.hasNextPage ? (
          <Button disabled={found.isFetchingNextPage} onClick={() => void found.fetchNextPage()}>
            {found.isFetchingNextPage ? "Checking…" : "Check more translations"}
          </Button>
        ) : null}
      </section>

      <section className="card" aria-labelledby="ignored-heading">
        <h2 id="ignored-heading">Ignored findings</h2>
        {ignored.data === undefined || ignored.data.length === 0 ? (
          <p className="muted">Nobody ignored a finding.</p>
        ) : (
          <table className="rows rows-stack">
            <thead>
              <tr>
                <th scope="col">Translation</th>
                <th scope="col">Finding</th>
                <th scope="col">By</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {ignored.data.map((entry) => (
                <tr key={`${entry.keyId} ${entry.lang} ${entry.check} ${entry.detail}`}>
                  <th scope="row">
                    <span className="row-title">
                      {nameInProject({ namespace: entry.namespace, name: entry.key })}
                    </span>
                    <span className="muted">{languageName(entry.lang)}</span>
                  </th>
                  <td data-label="Finding">
                    {CHECK_DESCRIPTIONS[entry.check].label}: {entry.detail}
                  </td>
                  <td data-label="By">{entry.by ?? "A removed member"}</td>
                  <td>
                    {allowed(entry.lang) ? (
                      <Button
                        className="btn-small"
                        disabled={busy}
                        aria-label={`Report ${entry.key} in ${languageName(entry.lang)} again`}
                        onClick={() =>
                          ignoring.mutate({
                            keyId: entry.keyId,
                            lang: entry.lang,
                            check: entry.check,
                            detail: entry.detail,
                            ignored: false,
                          })
                        }
                      >
                        Report again
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {canManage ? <LevelSettings project={project} /> : null}
    </>
  );
}
