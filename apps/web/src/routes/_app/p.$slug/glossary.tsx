import { createFileRoute, getRouteApi, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { TermDialog } from "~/components/glossary/term-dialog";
import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { deleteTermFn, getGlossaryFn } from "~/server/functions/glossary";
import type { GlossaryEntry } from "~/server/repo/glossary";

const projectRoute = getRouteApi("/_app/p/$slug");

export const Route = createFileRoute("/_app/p/$slug/glossary")({
  loader: ({ params }) => getGlossaryFn({ data: { slug: params.slug } }),
  component: GlossaryPage,
});

type OpenDialog = { entry: GlossaryEntry | null } | null;

function GlossaryPage() {
  const t = useText();
  const { terms, canManage } = Route.useLoaderData();
  const { project } = projectRoute.useLoaderData();
  const router = useRouter();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const refresh = () => router.invalidate();

  const remove = useSubmit(async (termId: string) => {
    await deleteTermFn({ data: { slug: project.slug, termId } });
    await refresh();
  });

  return (
    <section className="card" aria-labelledby="glossary-heading">
      <div className="page-heading">
        <h2 id="glossary-heading">{t("nav.glossary")}</h2>
        {canManage ? (
          <Button variant="primary" onClick={() => setDialog({ entry: null })}>
            {t("glossary.add")}
          </Button>
        ) : null}
      </div>
      <p className="muted">{t("glossary.about")}</p>
      <FormError message={remove.error} />
      {terms.length === 0 ? (
        <p className="muted">{t("glossary.empty")}</p>
      ) : (
        <table className="rows rows-stack">
          <thead>
            <tr>
              <th scope="col">{t("glossary.term")}</th>
              <th scope="col">{t("glossary.rule")}</th>
              <th scope="col">{t("common.translations")}</th>
              {canManage ? <th scope="col">{t("common.actions")}</th> : null}
            </tr>
          </thead>
          <tbody>
            {terms.map((entry) => (
              <tr key={entry.id}>
                <th scope="row">
                  <span className="row-title">{entry.term}</span>
                  <span className="muted">
                    {[entry.caseSensitive ? t("glossary.exactCase") : null, entry.note]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </th>
                <td data-label={t("glossary.rule")}>{t(`glossary.${entry.kind}`)}</td>
                <td data-label={t("common.translations")}>
                  {Object.keys(entry.translations).length === 0 ? (
                    <span className="muted">—</span>
                  ) : (
                    <dl className="facts">
                      {Object.entries(entry.translations).map(([lang, text]) => (
                        <div key={lang} className="fact">
                          <dt>
                            <code>{lang}</code>
                          </dt>
                          <dd>{text}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </td>
                {canManage ? (
                  <td>
                    <div className="row-actions">
                      <Button
                        aria-label={t("common.editNamed", { name: entry.term })}
                        onClick={() => setDialog({ entry })}
                      >
                        {t("common.edit")}
                      </Button>
                      <Button
                        variant="danger"
                        aria-label={t("glossary.deleteNamed", { name: entry.term })}
                        disabled={remove.pending}
                        onClick={() => void remove.run(entry.id)}
                      >
                        {t("common.delete")}
                      </Button>
                    </div>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {dialog ? (
        <TermDialog
          slug={project.slug}
          languages={project.languages}
          entry={dialog.entry}
          onClose={() => setDialog(null)}
          onSaved={refresh}
        />
      ) : null}
    </section>
  );
}
