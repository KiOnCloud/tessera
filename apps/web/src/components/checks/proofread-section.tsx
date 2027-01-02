import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { countUnreadFn, proofreadFn } from "~/server/functions/checks";

type ProofreadSectionProps = {
  slug: string;
  languages: readonly string[];
  onRead: () => Promise<unknown>;
};

type Progress = { total: number; read: number; mistakes: number; notRead: number };

export function ProofreadSection({ slug, languages, onRead }: ProofreadSectionProps) {
  const t = useText();
  const [isAsking, setAsking] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const isStopped = useRef(false);
  const unread = useQuery({
    queryKey: ["checks", slug, "unread", languages],
    queryFn: () => countUnreadFn({ data: { slug, languages: [...languages] } }),
    staleTime: 0,
  });

  const reading = useSubmit(async (total: number) => {
    isStopped.current = false;
    setAsking(false);
    let done: Progress = { total, read: 0, mistakes: 0, notRead: 0 };
    setProgress(done);
    try {
      let left = total;
      while (left > 0 && !isStopped.current) {
        const part = await proofreadFn({
          data: { slug, languages: [...languages], skip: done.notRead },
        });
        done = {
          total,
          read: done.read + part.read,
          mistakes: done.mistakes + part.mistakes,
          notRead: done.notRead + part.notRead,
        };
        setProgress(done);
        left = part.read + part.notRead === 0 ? 0 : part.left;
      }
    } finally {
      await Promise.all([unread.refetch(), onRead()]);
    }
  });
  const count = unread.data ?? 0;

  return (
    <section className="card" aria-labelledby="proofread-heading">
      <h2 id="proofread-heading">{t("proofread.heading")}</h2>
      <p className="muted">{t("proofread.about")}</p>
      {reading.pending && progress !== null ? (
        <>
          <p role="status">{t("proofread.progress", progress)}</p>
          <Button
            onClick={() => {
              isStopped.current = true;
            }}
          >
            {t("proofread.stop")}
          </Button>
        </>
      ) : (
        <>
          {progress === null ? null : (
            <p role="status">
              {t("proofread.done", progress)}
              {progress.notRead > 0
                ? ` ${t("proofread.notRead", { count: progress.notRead })}`
                : ""}
            </p>
          )}
          {unread.isPending ? null : count === 0 ? (
            <p>{t("proofread.nothing")}</p>
          ) : isAsking ? (
            <>
              <p>{t("proofread.confirm", { count })}</p>
              <div className="form-actions">
                <Button variant="primary" onClick={() => void reading.run(count)}>
                  {t("proofread.read", { count })}
                </Button>
                <Button onClick={() => setAsking(false)}>{t("common.cancel")}</Button>
              </div>
            </>
          ) : (
            <Button onClick={() => setAsking(true)}>{t("proofread.start", { count })}</Button>
          )}
        </>
      )}
      <FormError message={reading.error ?? unread.error?.message ?? null} />
    </section>
  );
}
