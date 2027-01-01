import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import { Spoken } from "~/components/strings/spoken";
import { Button } from "~/components/ui/button";
import { useSubmit } from "~/hooks/use-submit";
import { useFormats, useText } from "~/hooks/use-text";
import { countUnreadFn, getBellFn, readEverythingFn } from "~/server/functions/notifications";
import type { NotificationView, WaitingTexts } from "~/server/repo/notifications";
import { speakerName } from "~/server/speech";
import { BellIcon } from "./nav-icons";

const LOOK_AGAIN_MS = 60_000;
const MOST_SHOWN = 99;

function News({ entry, onOpen }: { entry: NotificationView; onOpen: () => void }) {
  const t = useText();
  const { moment } = useFormats();
  const at = new Date(entry.createdAt);
  return (
    <li data-read={entry.read}>
      <Link
        to="/n/$commentId"
        params={{ commentId: entry.commentId }}
        preload={false}
        className="bell-entry"
        onClick={onOpen}
      >
        <strong>{t(`bell.${entry.kind}`, { name: speakerName(t, entry.by) })}</strong>
        <span className="bell-text">
          <Spoken parts={entry.parts} />
        </span>
        <span className="bell-place">
          {t("bell.place", { key: entry.key, project: entry.project })} ·{" "}
          <time dateTime={at.toISOString()}>{moment(at)}</time>
        </span>
      </Link>
    </li>
  );
}

function Waiting({ entry, onOpen }: { entry: WaitingTexts; onOpen: () => void }) {
  const t = useText();
  const kinds = [
    { status: "missing", count: entry.missing, label: t("bell.missing", { count: entry.missing }) },
    { status: "review", count: entry.review, label: t("bell.review", { count: entry.review }) },
  ] as const;
  return (
    <li>
      <span>{entry.project}</span>
      {kinds.map(({ status, label, count }) =>
        count === 0 ? null : (
          <Link
            key={status}
            to="/p/$slug/strings"
            params={{ slug: entry.slug }}
            search={{ status }}
            onClick={onOpen}
          >
            {label}
          </Link>
        ),
      )}
    </li>
  );
}

export function Bell() {
  const t = useText();
  const { number } = useFormats();
  const id = useId();
  const panel = useRef<HTMLElement>(null);
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const openedThread = useSearch({ strict: false, select: ({ thread }) => thread ?? null });
  const unread =
    useQuery({
      queryKey: ["bell", "unread", openedThread],
      queryFn: () => countUnreadFn(),
      placeholderData: keepPreviousData,
      staleTime: 0,
      refetchInterval: LOOK_AGAIN_MS,
      refetchOnWindowFocus: true,
    }).data ?? 0;
  const bell = useQuery({
    queryKey: ["bell", "panel"],
    queryFn: () => getBellFn(),
    enabled: open,
    staleTime: 0,
  });
  const readAll = useSubmit(async (upTo: number) => {
    await readEverythingFn({ data: { upTo } });
    await client.invalidateQueries({ queryKey: ["bell"] });
  });
  const close = () => panel.current?.hidePopover();

  return (
    <>
      <button
        type="button"
        className="icon-button bell-button"
        aria-label={t("bell.unread", { count: unread })}
        aria-expanded={open}
        popoverTarget={id}
      >
        <BellIcon />
        {unread === 0 ? null : (
          <span className="bell-count" aria-hidden="true">
            {unread > MOST_SHOWN ? `${number(MOST_SHOWN)}+` : number(unread)}
          </span>
        )}
      </button>
      <section
        id={id}
        ref={panel}
        popover="auto"
        className="bell-panel"
        aria-label={t("bell.title")}
        onToggle={(event) => setOpen(event.newState === "open")}
      >
        <header className="bell-head">
          <h2 className="bell-title">{t("bell.title")}</h2>
          {bell.data !== undefined && unread > 0 ? (
            <Button
              className="btn-small"
              disabled={readAll.pending}
              onClick={() => void readAll.run(bell.data.at)}
            >
              {t("bell.readAll")}
            </Button>
          ) : null}
        </header>
        {bell.isPending ? <p className="muted">{t("common.loading")}</p> : null}
        {bell.isError ? <p className="form-error">{bell.error.message}</p> : null}
        {readAll.error === null ? null : <p className="form-error">{readAll.error}</p>}
        {bell.data === undefined ? null : (
          <>
            {bell.data.notifications.length === 0 ? (
              <p className="muted">{t("bell.none")}</p>
            ) : (
              <ul className="bell-list">
                {bell.data.notifications.map((entry) => (
                  <News key={entry.commentId} entry={entry} onOpen={close} />
                ))}
              </ul>
            )}
            {bell.data.waiting.length === 0 ? null : (
              <>
                <h3>{t("bell.waiting")}</h3>
                <ul className="bell-waiting">
                  {bell.data.waiting.map((entry) => (
                    <Waiting key={entry.slug} entry={entry} onOpen={close} />
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </section>
    </>
  );
}
