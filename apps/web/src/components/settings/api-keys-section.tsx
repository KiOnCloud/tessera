import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { CheckField, Field, FormError } from "~/components/ui/field";
import { RichText } from "~/components/ui/rich-text";
import { useSubmit } from "~/hooks/use-submit";
import { useFormats, useText } from "~/hooks/use-text";
import { KEY_SCOPES, type KeyScope } from "~/server/authz";
import { createApiKeyFn, listApiKeysFn, revokeApiKeyFn } from "~/server/functions/api-keys";

type NewKey = { name: string; secret: string; copied: boolean };

export function ApiKeysSection({ slug }: { slug: string }) {
  const t = useText();
  const { day, moment } = useFormats();
  const queryClient = useQueryClient();
  const queryKey = ["api-keys", slug];
  const keys = useQuery({ queryKey, queryFn: () => listApiKeysFn({ data: { slug } }) });
  const [scopes, setScopes] = useState<readonly KeyScope[]>(["read", "write"]);
  const [created, setCreated] = useState<NewKey | null>(null);

  const create = useSubmit(async (form: HTMLFormElement) => {
    const name = String(new FormData(form).get("name"));
    const { key, secret } = await createApiKeyFn({ data: { slug, name, scopes } });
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
      <h2 id="api-keys-heading">{t("settings.keys.heading")}</h2>
      <p className="muted">{t("settings.keys.about")}</p>

      {created === null ? null : (
        <div className="key-reveal" role="status">
          <p>
            <RichText
              id="settings.keys.reveal"
              values={{ name: created.name }}
              parts={{
                strong: (text) => <strong>{text}</strong>,
                code: (text) => <code>{text}</code>,
              }}
            />
          </p>
          <code className="secret" data-testid="new-api-key">
            {created.secret}
          </code>
          <div className="key-reveal-actions">
            <Button variant="primary" onClick={() => void copy.run(created)}>
              {created.copied ? t("common.copied") : t("settings.keys.copy")}
            </Button>
            <Button onClick={() => setCreated(null)}>{t("settings.keys.saved")}</Button>
          </div>
          <FormError message={copy.error} />
        </div>
      )}

      {keys.isPending ? (
        <p className="muted">{t("settings.keys.loading")}</p>
      ) : keys.isError ? (
        <FormError message={keys.error.message} />
      ) : keys.data.length === 0 ? (
        <p className="muted">{t("settings.keys.none")}</p>
      ) : (
        <table className="rows rows-stack">
          <thead>
            <tr>
              <th scope="col">{t("common.name")}</th>
              <th scope="col">{t("settings.keys.key")}</th>
              <th scope="col">{t("settings.keys.may")}</th>
              <th scope="col">{t("settings.keys.created")}</th>
              <th scope="col">{t("settings.keys.lastUsed")}</th>
              <th scope="col">{t("common.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {keys.data.map((key) => (
              <tr key={key.id}>
                <th scope="row">{key.name}</th>
                <td data-label={t("settings.keys.key")}>
                  <code>{key.prefix}…</code>
                </td>
                <td data-label={t("settings.keys.may")}>{key.scopes.join(", ")}</td>
                <td data-label={t("settings.keys.created")}>
                  {key.createdBy === null
                    ? day(key.createdAt)
                    : t("settings.keys.createdBy", {
                        day: day(key.createdAt),
                        name: key.createdBy,
                      })}
                </td>
                <td data-label={t("settings.keys.lastUsed")}>
                  {key.lastUsedAt === null ? t("common.never") : moment(key.lastUsedAt)}
                </td>
                <td>
                  <Button
                    variant="danger"
                    aria-label={t("settings.keys.revokeNamed", { name: key.name })}
                    disabled={revoke.pending}
                    onClick={() => void revoke.run(key.id)}
                  >
                    {t("settings.keys.revoke")}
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
        className="stack-form"
        onSubmit={(event) => {
          event.preventDefault();
          void create.run(event.currentTarget);
        }}
      >
        <Field
          label={t("settings.keys.name")}
          name="name"
          required
          maxLength={60}
          placeholder={t("settings.keys.nameExample")}
        />
        {KEY_SCOPES.map((scope) => (
          <CheckField
            key={scope}
            label={t(`settings.keys.scope.${scope}`)}
            checked={scopes.includes(scope)}
            onChange={(checked) =>
              setScopes(checked ? [...scopes, scope] : scopes.filter((chosen) => chosen !== scope))
            }
          />
        ))}
        <Button type="submit" variant="primary" disabled={create.pending || scopes.length === 0}>
          {create.pending ? t("common.creating") : t("settings.keys.create")}
        </Button>
      </form>
      <FormError message={create.error} />
      <p className="field-hint">{t("settings.keys.revoking")}</p>
    </section>
  );
}
