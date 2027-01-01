import { createFileRoute, getRouteApi, useRouter } from "@tanstack/react-router";
import { nameInProject } from "@tessera/core/namespaces";
import { useState } from "react";
import { describeOperation, describeUndo } from "~/components/strings/bulk-model";
import { Button } from "~/components/ui/button";
import { Dialog } from "~/components/ui/dialog";
import { FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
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

const when = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

function Moment({ at }: { at: Date }) {
  return <time dateTime={at.toISOString()}>{when.format(at)} UTC</time>;
}

function ActivityPage() {
  const { operations, trash } = Route.useLoaderData();
  const { project } = projectRoute.useLoaderData();
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const slug = project.slug;

  const undo = useSubmit(async (operationId: string) => {
    setMessage(null);
    const result = await undoOperationFn({ data: { slug, operationId } });
    setMessage(describeUndo(result));
    await router.invalidate();
  });
  const restore = useSubmit(async (key: { id: string; name: string }) => {
    setMessage(null);
    await restoreKeysFn({ data: { slug, keyIds: [key.id] } });
    setMessage(`${key.name} is back on the board.`);
    await router.invalidate();
  });
  const [purging, setPurging] = useState<{ id: string; name: string } | null>(null);
  const purge = useSubmit(async (key: { id: string; name: string }) => {
    setMessage(null);
    await purgeKeysFn({ data: { slug, keyIds: [key.id] } });
    setPurging(null);
    setMessage(`${key.name} is deleted for good.`);
    await router.invalidate();
  });

  return (
    <>
      <p role="status" className="fill-note">
        {message}
      </p>
      <section className="card" aria-labelledby="recent-heading">
        <h2 id="recent-heading">Recent actions</h2>
        <p className="muted">
          What changed on many strings at once in the last 24 hours, and what translation memory
          filled. Undo leaves alone what somebody changed afterwards.
        </p>
        <FormError message={undo.error} />
        {operations.length === 0 ? (
          <p className="muted">No action in the last 24 hours.</p>
        ) : (
          <table className="rows rows-stack">
            <thead>
              <tr>
                <th scope="col">Action</th>
                <th scope="col">By</th>
                <th scope="col">When</th>
                <th scope="col">Undo</th>
              </tr>
            </thead>
            <tbody>
              {operations.map((entry) => (
                <tr key={entry.id}>
                  <th scope="row">{describeOperation(entry.action, entry.items)}</th>
                  <td data-label="By">{entry.actor ?? "API key or deleted account"}</td>
                  <td data-label="When">
                    <Moment at={entry.at} />
                  </td>
                  <td>
                    {entry.undone ? (
                      <span className="muted">Undone</span>
                    ) : entry.mayUndo ? (
                      <Button
                        className="btn-small"
                        disabled={undo.pending}
                        onClick={() => void undo.run(entry.id)}
                      >
                        Undo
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
          <h2 id="trash-heading">Trash</h2>
          <p className="muted">
            Deleted keys keep their translations here for 30 days. After that they are deleted for
            good.
            {trash.total > trash.keys.length
              ? ` Showing the latest ${trash.keys.length} of ${trash.total}.`
              : ""}
          </p>
          <FormError message={restore.error} />
          {trash.keys.length === 0 ? (
            <p className="muted">The trash is empty.</p>
          ) : (
            <table className="rows rows-stack">
              <thead>
                <tr>
                  <th scope="col">Key</th>
                  <th scope="col">Translations</th>
                  <th scope="col">Deleted</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {trash.keys.map((key) => (
                  <tr key={key.id}>
                    <th scope="row">
                      <span className="row-title">{nameInProject(key)}</span>
                      <span className="muted">{key.sourceText}</span>
                    </th>
                    <td data-label="Translations">{key.translations}</td>
                    <td data-label="Deleted">
                      {key.deletedAt === null ? null : <Moment at={key.deletedAt} />}
                    </td>
                    <td>
                      <div className="row-actions">
                        <Button
                          className="btn-small"
                          disabled={restore.pending}
                          aria-label={`Restore ${key.name}`}
                          onClick={() => void restore.run(key)}
                        >
                          Restore
                        </Button>
                        <Button
                          className="btn-small"
                          variant="danger"
                          aria-label={`Delete ${key.name} for good`}
                          onClick={() => setPurging(key)}
                        >
                          Delete for good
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
        <Dialog title={`Delete ${purging.name} for good`} onClose={() => setPurging(null)}>
          <p>The key, its translations and their history are deleted. This cannot be undone.</p>
          <FormError message={purge.error} />
          <div className="dialog-actions">
            <Button onClick={() => setPurging(null)}>Cancel</Button>
            <Button
              variant="danger"
              disabled={purge.pending}
              onClick={() => void purge.run(purging)}
            >
              Delete for good
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
