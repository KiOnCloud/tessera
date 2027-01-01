import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { addWebsiteFn, listWebsitesFn, removeWebsiteFn } from "~/server/functions/websites";

export function WebsitesSection({ slug, manages }: { slug: string; manages: boolean }) {
  const t = useText();
  const [typed, setTyped] = useState("");
  const websites = useQuery({
    queryKey: ["websites", slug],
    queryFn: () => listWebsitesFn({ data: { slug } }),
  });
  const add = useSubmit(async () => {
    await addWebsiteFn({ data: { slug, website: typed } });
    setTyped("");
    await websites.refetch();
  });
  const remove = useSubmit(async (website: string) => {
    await removeWebsiteFn({ data: { slug, website } });
    await websites.refetch();
  });

  return (
    <section className="card" aria-labelledby="websites-heading">
      <h2 id="websites-heading">{t("websites.heading")}</h2>
      <p className="muted">{t("websites.about")}</p>
      {websites.data?.length === 0 ? <p>{t("websites.none")}</p> : null}
      <ul className="websites">
        {websites.data?.map(({ origin }) => (
          <li key={origin}>
            <code>{origin}</code>
            {manages ? (
              <Button
                className="btn-small"
                disabled={remove.pending}
                aria-label={t("websites.removeNamed", { website: origin })}
                onClick={() => void remove.run(origin)}
              >
                {t("common.remove")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {manages ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void add.run();
          }}
        >
          <Field
            label={t("websites.address")}
            hint={t("websites.addressHint")}
            type="url"
            value={typed}
            required
            onChange={(event) => setTyped(event.target.value)}
          />
          <Button type="submit" disabled={add.pending}>
            {t("websites.add")}
          </Button>
        </form>
      ) : null}
      <FormError message={websites.error?.message ?? add.error ?? remove.error} />
    </section>
  );
}
