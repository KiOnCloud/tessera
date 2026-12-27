import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { createApiKeyFn, listApiKeysFn, revokeApiKeyFn } from "~/server/functions/api-keys";

const day = new Intl.DateTimeFormat("en", { dateStyle: "medium" });
const moment = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

type NewKey = { name: string; secret: string; copied: boolean };

export function ApiKeysSection({ slug }: { slug: string }) {
  const queryClient = useQueryClient();
  const queryKey = ["api-keys", slug];
  const keys = useQuery({ queryKey, queryFn: () => listApiKeysFn({ data: { slug } }) });
  const [created, setCreated] = useState<NewKey | null>(null);

  const create = useSubmit(async (form: HTMLFormElement) => {
    const name = String(new FormData(form).get("name"));
    const { key, secret } = await createApiKeyFn({ data: { slug, name } });
    setCreated({ name: key.name, secret, copied: false });
    form.reset();
    await queryClient.invalidateQueries({ queryKey });
  });
  const revoke = useSubmit(async (keyId: string) => {
    await revokeApiKeyFn({ data: { slug, keyId } });
    await queryClient.invalidateQueries({ queryKey });
  });
  const copy = useSubmit(async (key: NewKey) => {
    await navigator.clipboard.writeText(key.secret);
    setCreated({ ...key, copied: true });
  });

  return (
    <section className="card" aria-labelledby="api-keys-heading">
      <h2 id="api-keys-heading">API keys</h2>
      <p className="muted">
        A key lets the tessera command line tool, or a job in your pipeline, push the source file
        and pull translations. It works for this project only and can do what a developer can do
        with files.
      </p>

      {created === null ? null : (
        <div className="key-reveal" role="status">
          <p>
            <strong>Copy the key {created.name} now.</strong> It is shown this once and cannot be
            shown again. Keep it in your pipeline's secrets as <code>TESSERA_API_KEY</code>, never
            in the repository.
          </p>
          <code className="secret" data-testid="new-api-key">
            {created.secret}
          </code>
          <div className="key-reveal-actions">
            <Button variant="primary" onClick={() => void copy.run(created)}>
              {created.copied ? "Copied" : "Copy key"}
            </Button>
            <Button onClick={() => setCreated(null)}>I have saved it</Button>
          </div>
          <FormError message={copy.error} />
        </div>
      )}

      {keys.isPending ? (
        <p className="muted">Loading keys…</p>
      ) : keys.isError ? (
        <FormError message={keys.error.message} />
      ) : keys.data.length === 0 ? (
        <p className="muted">This project has no API keys.</p>
      ) : (
        <table className="rows rows-stack">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Key</th>
              <th scope="col">Created</th>
              <th scope="col">Last used</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {keys.data.map((key) => (
              <tr key={key.id}>
                <th scope="row">{key.name}</th>
                <td data-label="Key">
                  <code>{key.prefix}…</code>
                </td>
                <td data-label="Created">{day.format(key.createdAt)}</td>
                <td data-label="Last used">
                  {key.lastUsedAt === null ? "Never" : moment.format(key.lastUsedAt)}
                </td>
                <td>
                  <Button
                    variant="danger"
                    aria-label={`Revoke ${key.name}`}
                    disabled={revoke.pending}
                    onClick={() => void revoke.run(key.id)}
                  >
                    Revoke
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <FormError message={revoke.error} />

      <form
        method="post"
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          void create.run(event.currentTarget);
        }}
      >
        <Field label="Key name" name="name" required maxLength={60} placeholder="GitHub Actions" />
        <Button type="submit" variant="primary" disabled={create.pending}>
          {create.pending ? "Creating…" : "Create key"}
        </Button>
      </form>
      <FormError message={create.error} />
      <p className="field-hint">
        Revoking a key stops it at once. Anything still using it gets an error until you give it a
        new key.
      </p>
    </section>
  );
}
