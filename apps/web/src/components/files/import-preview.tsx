import type { TextChange } from "@tessera/core/formats/diff";
import { type ReactNode, useState } from "react";
import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import { RichText } from "~/components/ui/rich-text";
import { useText } from "~/hooks/use-text";
import type { Message, TextKey } from "~/i18n/text";
import type { ImportPreview as Preview } from "~/server/functions/files";
import type { Sample } from "~/server/repo/files";

type ImportPreviewProps = {
  preview: Preview;
  pending: boolean;
  error: string | null;
  onApply: (deleteRemoved: boolean) => void;
  onCancel: () => void;
};

const sameLocale = (a: string, b: string) =>
  a.replaceAll("_", "-").toLowerCase() === b.replaceAll("_", "-").toLowerCase();

function Listed<Item>({
  title,
  sample,
  render,
}: {
  title: string;
  sample: Sample<Item>;
  render: (item: Item) => { key: string; line: ReactNode };
}) {
  const t = useText();
  if (sample.total === 0) return null;
  const hidden = sample.total - sample.items.length;
  return (
    <details className="preview-list">
      <summary>{title}</summary>
      <ul>
        {sample.items.map((item) => {
          const { key, line } = render(item);
          return <li key={key}>{line}</li>;
        })}
        {hidden > 0 ? <li className="muted">{t("preview.andMore", { count: hidden })}</li> : null}
      </ul>
    </details>
  );
}

const name = (value: string) => ({ key: value, line: <code>{value}</code> });

const change = (value: TextChange) => ({
  key: value.name,
  line: (
    <>
      <code>{value.name}</code>: {value.before} → {value.after}
    </>
  ),
});

function countsOf(preview: Preview): { count: number; label: TextKey }[] {
  if (preview.kind === "source") {
    return [
      { count: preview.added.total, label: "preview.newKeys" },
      { count: preview.changed.total, label: "preview.changedSources" },
      { count: preview.removed.total, label: "preview.removedKeys" },
      { count: preview.contextChanged, label: "preview.contextNotes" },
    ];
  }
  return [
    { count: preview.added.total, label: "preview.newTranslations" },
    { count: preview.changed.total, label: "preview.changedTranslations" },
    { count: preview.statusOnly.total, label: "preview.statusOnly" },
  ];
}

const statusOf = (preview: Preview): Message => ({
  key: `status.${preview.kind === "source" ? "review" : preview.status}`,
});

function hasWork(preview: Preview): boolean {
  const listed = countsOf(preview).some((entry) => entry.count > 0);
  return preview.kind === "source" ? listed || preview.layoutChanged : listed;
}

export function ImportPreview({ preview, pending, error, onApply, onCancel }: ImportPreviewProps) {
  const t = useText();
  const [deleteRemoved, setDeleteRemoved] = useState(false);
  const counts = countsOf(preview).filter((entry) => entry.count > 0);
  const work = hasWork(preview);

  return (
    <section className="preview" aria-labelledby="preview-heading">
      <h3 id="preview-heading">{t("preview.heading", { filename: preview.filename })}</h3>
      {work ? (
        <ul className="preview-counts">
          {counts.map((entry) => (
            <li key={entry.label}>
              {t(entry.label, { count: entry.count, status: statusOf(preview) })}
            </li>
          ))}
          <li className="muted">{t("preview.unchanged", { count: preview.unchanged })}</li>
        </ul>
      ) : (
        <p>{t("preview.nothing")}</p>
      )}

      {preview.kind === "source" ? (
        <>
          <Listed title={t("preview.listNewKeys")} sample={preview.added} render={name} />
          <Listed
            title={t("preview.listChangedSources")}
            sample={preview.changed}
            render={change}
          />
          <Listed title={t("preview.listRemovedKeys")} sample={preview.removed} render={name} />
          {preview.changed.total > 0 ? (
            <p className="note">{t("preview.sourceChangeNote")}</p>
          ) : null}
          {preview.layoutChanged && counts.length === 0 ? (
            <p className="note">{t("preview.layoutNote")}</p>
          ) : null}
          {preview.removed.total > 0 ? (
            <label className="check">
              <input
                type="checkbox"
                className="check-box"
                checked={deleteRemoved}
                onChange={(event) => setDeleteRemoved(event.target.checked)}
              />
              {t("preview.deleteRemoved", { count: preview.removed.total })}
            </label>
          ) : null}
        </>
      ) : (
        <>
          <Listed title={t("preview.listNewTranslations")} sample={preview.added} render={name} />
          <Listed
            title={t("preview.listChangedTranslations")}
            sample={preview.changed}
            render={change}
          />
          <Listed
            title={t("preview.listHeld", { count: preview.heldForReview.total })}
            sample={preview.heldForReview}
            render={name}
          />
          <Listed
            title={t("preview.listUnknown", { count: preview.unknown.total })}
            sample={preview.unknown}
            render={name}
          />
          {preview.blank > 0 ? (
            <p className="note">{t("preview.blank", { count: preview.blank })}</p>
          ) : null}
          {preview.locale !== null && !sameLocale(preview.locale, preview.lang) ? (
            <p className="note">
              <RichText
                id="preview.localeNote"
                values={{ locale: preview.locale, lang: preview.lang }}
                parts={{ code: (text) => <code>{text}</code> }}
              />
            </p>
          ) : null}
        </>
      )}

      {preview.format !== preview.exportsAs ? (
        <p className="note">
          {t("preview.formatNote", {
            format: { key: `fileFormat.${preview.format}` },
            exportsAs: { key: `fileFormat.${preview.exportsAs}` },
          })}
        </p>
      ) : null}
      {preview.reformatted ? <p className="note">{t("preview.reformattedNote")}</p> : null}

      <FormError message={error} />
      <div className="dialog-actions">
        <Button onClick={onCancel}>{t("common.cancel")}</Button>
        {work ? (
          <Button variant="primary" disabled={pending} onClick={() => onApply(deleteRemoved)}>
            {pending ? t("common.importing") : t("files.applyImport")}
          </Button>
        ) : null}
      </div>
    </section>
  );
}
