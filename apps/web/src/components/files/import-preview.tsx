import type { TextChange } from "@tessera/core/formats/diff";
import { FILE_FORMAT_NAMES } from "@tessera/core/formats/types";
import { type ReactNode, useState } from "react";
import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import type { ImportPreview as Preview } from "~/server/functions/files";
import type { Sample } from "~/server/repo/files";

type ImportPreviewProps = {
  preview: Preview;
  pending: boolean;
  error: string | null;
  onApply: (deleteRemoved: boolean) => void;
  onCancel: () => void;
};

const STATUS_NAMES = { review: "To review", approved: "Approved" } as const;

const counted = (count: number, one: string, many: string) =>
  `${count.toLocaleString("en")} ${count === 1 ? one : many}`;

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
        {hidden > 0 ? <li className="muted">and {hidden.toLocaleString("en")} more</li> : null}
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

function countsOf(preview: Preview): { count: number; label: string }[] {
  if (preview.kind === "source") {
    return [
      { count: preview.added.total, label: counted(preview.added.total, "new key", "new keys") },
      {
        count: preview.changed.total,
        label: counted(preview.changed.total, "changed source text", "changed source texts"),
      },
      {
        count: preview.removed.total,
        label: counted(preview.removed.total, "key not in this file", "keys not in this file"),
      },
      {
        count: preview.contextChanged,
        label: counted(preview.contextChanged, "context note updated", "context notes updated"),
      },
    ];
  }
  return [
    {
      count: preview.added.total,
      label: counted(preview.added.total, "new translation", "new translations"),
    },
    {
      count: preview.changed.total,
      label: counted(preview.changed.total, "changed translation", "changed translations"),
    },
    {
      count: preview.statusOnly.total,
      label: `${counted(preview.statusOnly.total, "translation keeps", "translations keep")} the same text and ${preview.statusOnly.total === 1 ? "becomes" : "become"} ${STATUS_NAMES[preview.status]}`,
    },
  ];
}

function hasWork(preview: Preview): boolean {
  const listed = countsOf(preview).some((entry) => entry.count > 0);
  return preview.kind === "source" ? listed || preview.layoutChanged : listed;
}

export function ImportPreview({ preview, pending, error, onApply, onCancel }: ImportPreviewProps) {
  const [deleteRemoved, setDeleteRemoved] = useState(false);
  const counts = countsOf(preview).filter((entry) => entry.count > 0);
  const work = hasWork(preview);

  return (
    <section className="preview" aria-labelledby="preview-heading">
      <h3 id="preview-heading">Preview of {preview.filename}</h3>
      {work ? (
        <ul className="preview-counts">
          {counts.map((entry) => (
            <li key={entry.label}>{entry.label}</li>
          ))}
          <li className="muted">{counted(preview.unchanged, "unchanged", "unchanged")}</li>
        </ul>
      ) : (
        <p>Nothing to import: Tessera already has everything in this file.</p>
      )}

      {preview.kind === "source" ? (
        <>
          <Listed title="New keys" sample={preview.added} render={name} />
          <Listed title="Changed source texts" sample={preview.changed} render={change} />
          <Listed title="Keys not in this file" sample={preview.removed} render={name} />
          {preview.changed.total > 0 ? (
            <p className="note">
              Approved translations of a changed source text go back to To review, marked Stale.
            </p>
          ) : null}
          {preview.layoutChanged && counts.length === 0 ? (
            <p className="note">
              The key order or the file layout changed. Exports will follow this file.
            </p>
          ) : null}
          {preview.removed.total > 0 ? (
            <label className="check">
              <input
                type="checkbox"
                className="check-box"
                checked={deleteRemoved}
                onChange={(event) => setDeleteRemoved(event.target.checked)}
              />
              Also delete the {counted(preview.removed.total, "key", "keys")} not in this file
            </label>
          ) : null}
        </>
      ) : (
        <>
          <Listed title="New translations" sample={preview.added} render={name} />
          <Listed title="Changed translations" sample={preview.changed} render={change} />
          <Listed
            title={`${counted(preview.heldForReview.total, "translation fails", "translations fail")} a check and will be imported as To review`}
            sample={preview.heldForReview}
            render={name}
          />
          <Listed
            title={`${counted(preview.unknown.total, "key is", "keys are")} not in this project and will be skipped`}
            sample={preview.unknown}
            render={name}
          />
          {preview.blank > 0 ? (
            <p className="note">
              {counted(preview.blank, "empty text is", "empty texts are")} skipped.
            </p>
          ) : null}
          {preview.locale !== null && !sameLocale(preview.locale, preview.lang) ? (
            <p className="note">
              This file says its locale is <code>{preview.locale}</code>, and you are importing it
              as <code>{preview.lang}</code>.
            </p>
          ) : null}
        </>
      )}

      {preview.format !== preview.exportsAs ? (
        <p className="note">
          This file is {FILE_FORMAT_NAMES[preview.format]}. The project exports{" "}
          {FILE_FORMAT_NAMES[preview.exportsAs]}, so its layout stays as it is.
        </p>
      ) : null}
      {preview.reformatted ? (
        <p className="note">
          Tessera writes this file slightly differently, for example its indentation or escapes. The
          first export will show those differences once.
        </p>
      ) : null}

      <FormError message={error} />
      <div className="dialog-actions">
        <Button onClick={onCancel}>Cancel</Button>
        {work ? (
          <Button variant="primary" disabled={pending} onClick={() => onApply(deleteRemoved)}>
            {pending ? "Importing…" : "Apply import"}
          </Button>
        ) : null}
      </div>
    </section>
  );
}
