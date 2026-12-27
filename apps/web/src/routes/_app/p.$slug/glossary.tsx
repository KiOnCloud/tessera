import { createFileRoute, getRouteApi, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { RULE_NAMES, TermDialog } from "~/components/glossary/term-dialog";
import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { deleteTermFn, getGlossaryFn } from "~/server/functions/glossary";
import type { GlossaryEntry } from "~/server/repo/glossary";

const projectRoute = getRouteApi("/_app/p/$slug");

export const Route = createFileRoute("/_app/p/$slug/glossary")({
  loader: ({ params }) => getGlossaryFn({ data: { slug: params.slug } }),
  component: GlossaryPage,
});

type OpenDialog = { entry: GlossaryEntry | null } | null;

function GlossaryPage() {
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
        <h2 id="glossary-heading">Glossary</h2>
        {canManage ? (
          <Button variant="primary" onClick={() => setDialog({ entry: null })}>
            Add term
          </Button>
        ) : null}
      </div>
      <p className="muted">
        Terms that must stay as they are, or that always have the same translation. A translation
        that breaks a term gets a warning, not a block.
      </p>
      <FormError message={remove.error} />
      {terms.length === 0 ? (
        <p className="muted">The glossary is empty.</p>
      ) : (
        <table className="rows rows-stack">
          <thead>
            <tr>
              <th scope="col">Term</th>
              <th scope="col">Rule</th>
              <th scope="col">Translations</th>
              {canManage ? <th scope="col">Actions</th> : null}
            </tr>
          </thead>
          <tbody>
            {terms.map((entry) => (
              <tr key={entry.id}>
                <th scope="row">
                  <span className="row-title">{entry.term}</span>
                  <span className="muted">
                    {[entry.caseSensitive ? "Exact case" : null, entry.note]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </th>
                <td data-label="Rule">{RULE_NAMES[entry.kind]}</td>
                <td data-label="Translations">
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
                        aria-label={`Edit ${entry.term}`}
                        onClick={() => setDialog({ entry })}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="danger"
                        aria-label={`Delete ${entry.term}`}
                        disabled={remove.pending}
                        onClick={() => void remove.run(entry.id)}
                      >
                        Delete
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
