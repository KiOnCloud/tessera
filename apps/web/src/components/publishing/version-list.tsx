import { useQuery } from "@tanstack/react-query";
import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useFormats, useText } from "~/hooks/use-text";
import { goBackToFn, listVersionsFn } from "~/server/functions/publications";

export const versionsKey = (slug: string, id: string) => ["versions", slug, id];

type VersionListProps = { slug: string; id: string; onChange: () => Promise<void> };

export function VersionList({ slug, id, onChange }: VersionListProps) {
  const t = useText();
  const { moment } = useFormats();
  const versions = useQuery({
    queryKey: versionsKey(slug, id),
    queryFn: () => listVersionsFn({ data: { slug, id } }),
  });
  const goBack = useSubmit(async (version: number) => {
    await goBackToFn({ data: { slug, id, version } });
    await onChange();
  });

  return (
    <div>
      <ol className="versions" aria-label={t("publishing.versions")}>
        {versions.data?.map(({ number, live, createdAt, by, actor, texts, changedFiles }) => (
          <li key={number} aria-label={t("publishing.version", { number })}>
            <span className="version-about">
              <strong>{t("publishing.version", { number })}</strong>
              <span className="muted">
                {moment(new Date(createdAt))}
                {" · "}
                {actor ?? t(`publishing.by.${by}`)}
                {" · "}
                {t("publishing.textCount", { count: texts })}
              </span>
              {changedFiles.length === 0 ? null : (
                <span className="muted version-files">
                  {t("publishing.changedFiles", { files: changedFiles.join(", ") })}
                </span>
              )}
            </span>
            {live ? (
              <span className="version-live">{t("publishing.isLive")}</span>
            ) : (
              <Button disabled={goBack.pending} onClick={() => void goBack.run(number)}>
                {t("publishing.goBack")}
              </Button>
            )}
          </li>
        ))}
      </ol>
      <p className="muted">{t("publishing.kept")}</p>
      <FormError message={goBack.error ?? versions.error?.message ?? null} />
    </div>
  );
}
