import type { ApiScreenshot } from "@tessera/core/api";
import { PICTURE_BYTES, PICTURE_TYPES } from "@tessera/core/picture";
import { useId, useState } from "react";
import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { deleteScreenshotFn } from "~/server/functions/screenshots";
import { useRefreshScreenshots, useScreenshots } from "./board-data";

type ScreenshotsProps = { slug: string; keyId: string; mayEdit: boolean; enabled: boolean };
type OneProps = { slug: string; screenshot: ApiScreenshot; onDelete: (() => void) | null };

const MEGABYTE = 1024 * 1024;

function Screenshot({ slug, screenshot, onDelete }: OneProps) {
  const t = useText();
  const [asked, setAsked] = useState(false);
  const { id, name, width, height, description } = screenshot;
  const address = `/api/p/${slug}/screenshots/${id}`;
  return (
    <li className="screenshot">
      <a href={address} target="_blank" rel="noreferrer">
        <img
          src={address}
          width={width}
          height={height}
          loading="lazy"
          alt={description ?? t("screenshots.alt", { name })}
        />
      </a>
      {description === null ? null : <p className="screenshot-about">{description}</p>}
      {onDelete === null ? null : asked ? (
        <p className="form-actions">
          <Button className="btn-small" variant="danger" onClick={onDelete}>
            {t("screenshots.deleteForGood")}
          </Button>
          <Button className="btn-small" onClick={() => setAsked(false)}>
            {t("common.cancel")}
          </Button>
        </p>
      ) : (
        <Button
          className="btn-small"
          aria-label={t("screenshots.deleteNamed", { name })}
          onClick={() => setAsked(true)}
        >
          {t("common.delete")}
        </Button>
      )}
    </li>
  );
}

async function send(slug: string, keyId: string, file: File): Promise<void> {
  const query = new URLSearchParams({ filename: file.name });
  const response = await fetch(`/api/p/${slug}/keys/${keyId}/screenshots?${query}`, {
    method: "POST",
    headers: { "content-type": file.type || "application/octet-stream" },
    body: file,
  });
  if (!response.ok) throw new Error(await response.text());
}

export function Screenshots({ slug, keyId, mayEdit, enabled }: ScreenshotsProps) {
  const t = useText();
  const inputId = useId();
  const found = useScreenshots(slug, keyId, enabled);
  const refresh = useRefreshScreenshots(slug, keyId);
  const add = useSubmit(async (files: readonly File[]) => {
    try {
      for (const file of files) {
        if (file.size > PICTURE_BYTES) {
          throw new Error(t("input.pictureTooLarge", { megabytes: PICTURE_BYTES / MEGABYTE }));
        }
        await send(slug, keyId, file);
      }
    } finally {
      await refresh();
    }
  });
  const remove = useSubmit(async (id: string) => {
    await deleteScreenshotFn({ data: { slug, id } });
    await refresh();
  });
  const screenshots = found.data ?? [];
  if (!mayEdit && screenshots.length === 0) return null;
  return (
    <section aria-label={t("screenshots.heading")}>
      <div className="editor-section-head">
        <p className="editor-section-title">{t("screenshots.heading")}</p>
        {mayEdit ? (
          <>
            <input
              id={inputId}
              className="visually-hidden"
              type="file"
              multiple
              accept={PICTURE_TYPES.join(",")}
              disabled={add.pending}
              onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                event.target.value = "";
                void add.run(files);
              }}
            />
            <label className="btn btn-small" htmlFor={inputId}>
              {add.pending ? t("screenshots.adding") : t("screenshots.add")}
            </label>
          </>
        ) : null}
      </div>
      {screenshots.length === 0 ? (
        <p className="muted">{t("screenshots.none")}</p>
      ) : (
        <ul className="screenshot-list">
          {screenshots.map((screenshot) => (
            <Screenshot
              key={screenshot.id}
              slug={slug}
              screenshot={screenshot}
              onDelete={mayEdit ? () => void remove.run(screenshot.id) : null}
            />
          ))}
        </ul>
      )}
      <FormError message={add.error ?? remove.error} />
    </section>
  );
}
