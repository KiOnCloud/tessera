import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import type { CheckFinding } from "@tessera/core/api";
import { nameInProject } from "@tessera/core/namespaces";
import { CHECK_IDS } from "@tessera/core/qa/index";
import { useState } from "react";
import { type FindingFilter, useFindings, useIgnored } from "~/components/checks/checks-data";
import { FindingsTable } from "~/components/checks/findings-table";
import { LevelSettings } from "~/components/checks/level-settings";
import { ProofreadSection } from "~/components/checks/proofread-section";
import { languageName } from "~/components/strings/language-name";
import { type DoneOperation, UndoNote } from "~/components/strings/undo-note";
import { Button } from "~/components/ui/button";
import { FormError, SelectField } from "~/components/ui/field";
import { useIgnoreFinding } from "~/hooks/use-ignore-finding";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { allows, mayTranslate } from "~/server/authz";
import { getAiStatusFn } from "~/server/functions/ai";
import { changeTilesFn } from "~/server/functions/bulk";

const projectRoute = getRouteApi("/_app/p/$slug");
const ANY = "";
const KEYS_PER_FIX = 500;

export const Route = createFileRoute("/_app/p/$slug/checks")({
  loader: () => getAiStatusFn(),
  component: ChecksPage,
});

function ChecksPage() {
  const t = useText();
  const { project, access } = projectRoute.useLoaderData();
  const slug = project.slug;
  const ai = Route.useLoaderData();
  const allowed = (lang: string) => mayTranslate(access, lang);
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
  const readable = filter.languages.filter(allowed);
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
    const text = t("checks.corrected", { count: changed });
    setDone(changed === 0 ? null : { id: operationId, message: text, details: [] });
    if (changed === 0) setMessage(t("checks.nothingCorrected"));
    await found.refetch();
  });
  const fixable = findings.filter(
    (finding) => finding.fixable && finding.check !== "capitalization" && allowed(finding.lang),
  );
  const busy = fix.pending || ignoring.isPending;

  return (
    <>
      <section className="card" aria-labelledby="findings-heading">
        <h2 id="findings-heading">{t("checks.findings")}</h2>
        <div className="filters">
          <SelectField
            label={t("common.language")}
            name="lang"
            value={lang}
            onChange={setLang}
            options={[
              {
                value: ANY,
                label:
                  access.languages !== null ? t("checks.yourLanguages") : t("checks.everyLanguage"),
              },
              ...project.languages.map((entry) => ({ value: entry, label: languageName(entry) })),
            ]}
          />
          <SelectField
            label={t("checks.check")}
            name="check"
            value={check}
            onChange={setCheck}
            options={[
              { value: ANY, label: t("checks.everyCheck") },
              ...CHECK_IDS.map((id) => ({ value: id, label: t(`check.${id}.label`) })),
            ]}
          />
          <SelectField
            label={t("level.label")}
            name="level"
            value={level}
            onChange={setLevel}
            options={[
              { value: ANY, label: t("level.any") },
              { value: "error", label: t("level.errors") },
              { value: "warn", label: t("level.warnings") },
            ]}
          />
        </div>
        <div className="finding-summary">
          <p role="status">
            {found.isPending
              ? t("checks.checking")
              : t(found.hasNextPage ? "checks.summarySoFar" : "checks.summary", {
                  findings: findings.length,
                  checked,
                })}
          </p>
          {check !== ANY && fixable.length > 0 ? (
            <Button disabled={busy} onClick={() => void fix.run(fixable)}>
              {t("checks.fixAll", { count: fixable.length })}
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
            mayIgnoreErrors={allows(access, "edit")}
            busy={busy}
            onFix={(finding) => void fix.run([finding])}
            onIgnore={({ keyId, lang: of, check: id, detail }) =>
              ignoring.mutate({ keyId, lang: of, check: id, detail, ignored: true })
            }
          />
        )}
        {found.hasNextPage ? (
          <Button disabled={found.isFetchingNextPage} onClick={() => void found.fetchNextPage()}>
            {found.isFetchingNextPage ? t("checks.checking") : t("checks.more")}
          </Button>
        ) : null}
      </section>

      {ai.available && readable.length > 0 ? (
        <ProofreadSection
          key={readable.join(" ")}
          slug={slug}
          languages={readable}
          onRead={() => found.refetch()}
        />
      ) : null}

      <section className="card" aria-labelledby="ignored-heading">
        <h2 id="ignored-heading">{t("checks.ignoredFindings")}</h2>
        {ignored.data === undefined || ignored.data.length === 0 ? (
          <p className="muted">{t("checks.nobodyIgnored")}</p>
        ) : (
          <table className="rows rows-stack">
            <thead>
              <tr>
                <th scope="col">{t("common.translation")}</th>
                <th scope="col">{t("checks.finding")}</th>
                <th scope="col">{t("common.by")}</th>
                <th scope="col">{t("common.actions")}</th>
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
                  <td data-label={t("checks.finding")}>
                    {t(`check.${entry.check}.label`)}: {entry.detail}
                  </td>
                  <td data-label={t("common.by")}>{entry.by ?? t("checks.removedMember")}</td>
                  <td>
                    {allowed(entry.lang) ? (
                      <Button
                        className="btn-small"
                        disabled={busy}
                        aria-label={t("checks.againNamed", {
                          key: entry.key,
                          language: languageName(entry.lang),
                        })}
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
                        {t("checks.again")}
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {allows(access, "manage") ? <LevelSettings project={project} /> : null}
    </>
  );
}
