import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useFormats, useText } from "~/hooks/use-text";
import { listDeliveriesFn, sendAgainFn } from "~/server/functions/webhooks";

const REFRESH_MS = 3000;

export const deliveriesKey = (slug: string, webhookId: string) => ["deliveries", slug, webhookId];

export function WebhookDeliveries({
  slug,
  webhook,
}: {
  slug: string;
  webhook: { id: string; url: string; active: boolean };
}) {
  const t = useText();
  const { moment } = useFormats();
  const queryClient = useQueryClient();
  const queryKey = deliveriesKey(slug, webhook.id);
  const deliveries = useQuery({
    queryKey,
    queryFn: () => listDeliveriesFn({ data: { slug, webhookId: webhook.id } }),
    refetchInterval: ({ state }) =>
      state.data?.some((delivery) => delivery.state === "waiting") ? REFRESH_MS : false,
  });
  const again = useSubmit(async (deliveryId: string) => {
    await sendAgainFn({ data: { slug, deliveryId } });
    await queryClient.invalidateQueries({ queryKey });
  });

  if (deliveries.isPending) return <p className="muted">{t("common.loading")}</p>;
  if (deliveries.isError) return <FormError message={deliveries.error.message} />;
  if (deliveries.data.length === 0) {
    return <p className="muted">{t("settings.webhooks.noDeliveries")}</p>;
  }
  return (
    <>
      <table
        className="rows rows-stack"
        aria-label={t("settings.webhooks.deliveriesTo", { url: webhook.url })}
      >
        <thead>
          <tr>
            <th scope="col">{t("settings.webhooks.event")}</th>
            <th scope="col">{t("settings.webhooks.when")}</th>
            <th scope="col">{t("settings.webhooks.attempts")}</th>
            <th scope="col">{t("settings.webhooks.outcome")}</th>
            <th scope="col">{t("common.actions")}</th>
          </tr>
        </thead>
        <tbody>
          {deliveries.data.map((delivery) => (
            <tr key={delivery.id}>
              <th scope="row">
                <code>{delivery.type}</code>
              </th>
              <td data-label={t("settings.webhooks.when")}>{moment(delivery.createdAt)}</td>
              <td data-label={t("settings.webhooks.attempts")}>{delivery.attempts}</td>
              <td data-label={t("settings.webhooks.outcome")}>
                {t(`settings.webhooks.state.${delivery.state}`)}
                {delivery.responseStatus === null
                  ? null
                  : ` · ${t("settings.webhooks.answered", { status: String(delivery.responseStatus) })}`}
                {delivery.problem === null || delivery.problem === "refused"
                  ? null
                  : ` · ${t(`settings.webhooks.problem.${delivery.problem}`)}`}
              </td>
              <td>
                {delivery.state === "waiting" || !webhook.active ? null : (
                  <Button disabled={again.pending} onClick={() => void again.run(delivery.id)}>
                    {t("settings.webhooks.sendAgain")}
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <FormError message={again.error} />
    </>
  );
}
