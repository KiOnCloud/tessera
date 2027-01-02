import { useRouter } from "@tanstack/react-router";
import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useFormats, useText } from "~/hooks/use-text";
import { endConnectionFn } from "~/server/functions/connections";
import type { ConnectionView } from "~/server/repo/connections";

export function ConnectionsSection({ connections }: { connections: readonly ConnectionView[] }) {
  const t = useText();
  const { day, moment } = useFormats();
  const router = useRouter();
  const end = useSubmit(async (id: string) => {
    await endConnectionFn({ data: { id } });
    await router.invalidate();
  });

  return (
    <section className="card" aria-labelledby="connections-heading">
      <h2 id="connections-heading">{t("connections.title")}</h2>
      <p className="muted">{t("connections.about")}</p>
      {connections.length === 0 ? (
        <p className="muted">{t("connections.none")}</p>
      ) : (
        <table className="rows rows-stack">
          <thead>
            <tr>
              <th scope="col">{t("common.name")}</th>
              <th scope="col">{t("connect.workspace")}</th>
              <th scope="col">{t("settings.keys.may")}</th>
              <th scope="col">{t("connections.since")}</th>
              <th scope="col">{t("settings.keys.lastUsed")}</th>
              <th scope="col">{t("common.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {connections.map((held) => (
              <tr key={held.id}>
                <th scope="row">
                  {held.command ? t("connections.command", { name: held.name }) : held.name}
                </th>
                <td data-label={t("connect.workspace")}>{held.workspace}</td>
                <td data-label={t("settings.keys.may")}>{held.scopes.join(", ")}</td>
                <td data-label={t("connections.since")}>{day(held.createdAt)}</td>
                <td data-label={t("settings.keys.lastUsed")}>
                  {held.lastUsedAt === null ? t("common.never") : moment(held.lastUsedAt)}
                </td>
                <td>
                  <Button
                    variant="danger"
                    aria-label={t("connections.endNamed", { name: held.name })}
                    disabled={end.pending}
                    onClick={() => void end.run(held.id)}
                  >
                    {t("connections.end")}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <FormError message={end.error} />
    </section>
  );
}
