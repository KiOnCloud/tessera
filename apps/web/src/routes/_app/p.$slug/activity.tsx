import { createFileRoute, getRouteApi, useRouter } from "@tanstack/react-router";
import { nameInProject } from "@tessera/core/namespaces";
import { useState } from "react";
import { describeOperation, describeUndo } from "~/components/strings/bulk-model";
import { Button } from "~/components/ui/button";
import { Dialog } from "~/components/ui/dialog";
import { FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useFormats, useText } from "~/hooks/use-text";
import {
  getActivityFn,
  purgeKeysFn,
  restoreKeysFn,
  undoOperationFn,
} from "~/server/functions/bulk";

const projectRoute = getRouteApi("/_app/p/$slug");

export const Route = createFileRoute("/_app/p/$slug/activity")({
  loader: ({ params }) => getActivityFn({ data: { slug: params.slug } }),
  component: ActivityPage,
});

function Moment({ at }: { at: Date }) {
  const t = useText();
  const { utcMoment } = useFormats();
  return <time dateTime={at.toISOString()}>{t("common.utc", { moment: utcMoment(at) })}</time>;
}

function ActivityPage() {
  const t = useText();
  const { operations, trash } = Route.useLoaderData();
  const { project } = projectRoute.useLoaderData();
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const slug = project.slug;

  const undo = useSubmit(async (operationId: string) => {
    setMessage(null);
    const result = await undoOperationFn({ data: { slug, operationId } });
    setMessage(describeUndo(t, result));
    await router.invalidate();
  });
  const restore = useSubmit(async (key: { id: string; name: string }) => {
    setMessage(null);
    await restoreKeysFn({ data: { slug, keyIds: [key.id] } });
    setMessage(t("activity.backOnBoard", { key: key.name }));
    await router.invalidate();
  });
  const [purging, setPurging] = useState<{ id: string; name: string } | null>(null);
  const purge = useSubmit(async (key: { id: string; name: string }) => {
    setMessage(null);
    await purgeKeysFn({ data: { slug, keyIds: [key.id] } });
    setPurging(null);
    setMessage(t("activity.purged", { key: key.name }));
    await router.invalidate();
  });

  return (
    <>
      <p role="status" className="fill-note">
        {message}
      </p>
      <section className="card" aria-labelledby="recent-heading">
        <h2 id="recent-heading">{t("activity.recent")}</h2>
        <p className="muted">{t("activity.about")}</p>
        <FormError message={undo.error} />
        {operations.length === 0 ? (
          <p className="muted">{t("activity.none")}</p>
        ) : (
          <table className="rows rows-stack">
            <thead>
              <tr>
                <th scope="col">{t("activity.action")}</th>
                <th scope="col">{t("common.by")}</th>
                <th scope="col">{t("activity.when")}</th>
                <th scope="col">{t("common.undo")}</th>
              </tr>
            </thead>
            <tbody>
              {operations.map((entry) => (
                <tr key={entry.id}>
                  <th scope="row">{describeOperation(t, entry.action, entry.items)}</th>
                  <td data-label={t("common.by")}>{entry.actor ?? t("activity.noActor")}</td>
                  <td data-label={t("activity.when")}>
                    <Moment at={entry.at} />
                  </td>
                  <td>
                    {entry.undone ? (
                      <span className="muted">{t("activity.undone")}</span>
                    ) : entry.mayUndo ? (
                      <Button
                        className="btn-small"
                        disabled={undo.pending}
                        onClick={() => void undo.run(entry.id)}
                      >
                        {t("common.undo")}
                      </Button>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {trash === null ? null : (
        <section className="card" aria-labelledby="trash-heading">
          <h2 id="trash-heading">{t("activity.trash")}</h2>
          <p className="muted">
            {t("activity.trashAbout")}
            {trash.total > trash.keys.length
              ? ` ${t("activity.trashLatest", { shown: trash.keys.length, total: trash.total })}`
              : ""}
          </p>
          <FormError message={restore.error} />
          {trash.keys.length === 0 ? (
            <p className="muted">{t("activity.trashEmpty")}</p>
          ) : (
            <table className="rows rows-stack">
              <thead>
                <tr>
                  <th scope="col">{t("activity.key")}</th>
                  <th scope="col">{t("common.translations")}</th>
                  <th scope="col">{t("activity.deleted")}</th>
                  <th scope="col">{t("common.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {trash.keys.map((key) => (
                  <tr key={key.id}>
                    <th scope="row">
                      <span className="row-title">{nameInProject(key)}</span>
                      <span className="muted">{key.sourceText}</span>
                    </th>
                    <td data-label={t("common.translations")}>{key.translations}</td>
                    <td data-label={t("activity.deleted")}>
                      {key.deletedAt === null ? null : <Moment at={key.deletedAt} />}
                    </td>
                    <td>
                      <div className="row-actions">
                        <Button
                          className="btn-small"
                          disabled={restore.pending}
                          aria-label={t("activity.restoreNamed", { key: key.name })}
                          onClick={() => void restore.run(key)}
                        >
                          {t("activity.restore")}
                        </Button>
                        <Button
                          className="btn-small"
                          variant="danger"
                          aria-label={t("activity.purgeNamed", { key: key.name })}
                          onClick={() => setPurging(key)}
                        >
                          {t("activity.purge")}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
      {purging === null ? null : (
        <Dialog
          title={t("activity.purgeNamed", { key: purging.name })}
          onClose={() => setPurging(null)}
        >
          <p>
            {t("activity.purgeAbout")} {t("common.noUndo")}
          </p>
          <FormError message={purge.error} />
          <div className="dialog-actions">
            <Button onClick={() => setPurging(null)}>{t("common.cancel")}</Button>
            <Button
              variant="danger"
              disabled={purge.pending}
              onClick={() => void purge.run(purging)}
            >
              {t("activity.purge")}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
