import { blockingErrors, findMarks, syntaxForFormat } from "@tessera/core/qa/index";
import { approve, saveDraft } from "@tessera/core/status";
import { useState } from "react";
import { statusLine } from "~/components/strings/board-model";
import { CheckList } from "~/components/strings/check-list";
import { languageName } from "~/components/strings/language-name";
import { MarkedText } from "~/components/strings/marked-text";
import { checksOf } from "~/components/strings/tile-checks";
import { Button } from "~/components/ui/button";
import { FormError, SelectField, TextAreaField } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { allows, mayTranslate } from "~/server/authz";
import {
  approveOnPageFn,
  editSourceOnPageFn,
  type OnPage,
  saveOnPageFn,
} from "~/server/functions/on-page";
import type { StringRow } from "~/server/repo/strings";
import type { PageRequest } from "./page-request";

type Typed = { at: string; text: string } | null;

type PageEditorProps = {
  request: PageRequest;
  page: Extract<OnPage, { isListed: true }>;
  lang: string;
  typed: Typed;
  onType: (typed: Typed) => void;
  onLanguage: (lang: string) => void;
  onSaved: (change: { row: StringRow; text: string; isShown: boolean }) => Promise<void>;
};

export function PageEditor(props: PageEditorProps) {
  const t = useText();
  const { request, page, lang, typed, onType } = props;
  const { project, access, strings, terms } = page;
  const [chosen, setChosen] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ at: string; text: string; isShown: boolean } | null>(null);
  const submit = useSubmit(async (row: StringRow, text: string, isApproving: boolean) => {
    const data = { address: request.address, website: request.website, keyId: row.id, lang, text };
    const isShown = await (lang === project.sourceLang
      ? editSourceOnPageFn
      : isApproving
        ? approveOnPageFn
        : saveOnPageFn)({ data });
    await props.onSaved({ row, text, isShown });
    setSaved({ at: `${row.id} ${lang}`, text, isShown });
  });

  const row = strings.find(({ id }) => id === chosen) ?? strings[0];
  if (row === undefined) return <p>{t("onPage.noString")}</p>;

  const at = `${row.id} ${lang}`;
  const isSource = lang === project.sourceLang;
  const tile = row.tiles[lang] ?? null;
  const current = isSource ? row.sourceText : (tile?.text ?? "");
  const draft = typed?.at === at ? typed.text : current;
  const type = (text: string) => onType(text === current ? null : { at, text });
  const mayWrite = isSource ? allows(access, "edit") : mayTranslate(access, lang);
  const mayApprove = !isSource && mayTranslate(access, lang, "review");
  const checks =
    isSource || draft.trim() === "" ? [] : checksOf(project, row, { lang, text: draft }, terms);
  const saving = saveDraft(tile, draft);
  const canSave = isSource
    ? draft.trim() !== "" && draft !== current
    : saving.ok && saving.history.length > 0;
  const approval = approve(tile, {
    text: draft,
    allowed: mayApprove,
    blockingErrors: blockingErrors(checks),
  });
  const canApprove = approval.ok && approval.history.length > 0;

  return (
    <>
      {strings.length === 1 ? (
        <p className="editor-key">{row.name}</p>
      ) : (
        <fieldset className="on-page-strings">
          <legend>{t("onPage.which")}</legend>
          {strings.map((string) => (
            <label key={string.id} className="check">
              <input
                type="radio"
                name="string"
                checked={string.id === row.id}
                disabled={typed !== null}
                onChange={() => setChosen(string.id)}
              />
              <span>
                {string.tiles[lang]?.text ?? string.sourceText}
                <small>{string.name}</small>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <SelectField
        label={t("common.language")}
        name="lang"
        value={lang}
        options={[project.sourceLang, ...project.languages].map((tag) => ({
          value: tag,
          label: languageName(tag),
        }))}
        onChange={(next) => {
          onType(null);
          props.onLanguage(next);
        }}
      />
      {isSource ? null : (
        <div>
          <p className="editor-section-title">{t("strings.source")}</p>
          <p className="editor-source" lang={project.sourceLang}>
            <MarkedText
              text={row.sourceText}
              marks={findMarks(row.sourceText, terms, syntaxForFormat(project.fileFormat))}
            />
          </p>
        </div>
      )}
      {row.context === null ? null : <p className="editor-context">{row.context}</p>}
      <TextAreaField
        label={t(isSource ? "strings.source" : "common.translation")}
        name="text"
        rows={4}
        lang={lang}
        value={draft}
        readOnly={!mayWrite || submit.pending}
        hint={isSource ? t("onPage.sourceHint") : statusLine(t, tile)}
        onChange={(event) => type(event.target.value)}
      />
      {checks.length === 0 ? null : (
        <CheckList checks={checks} onFix={mayWrite ? type : null} ignore={null} />
      )}
      {mayWrite ? (
        <div className="key-reveal-actions">
          {mayApprove ? (
            <Button
              variant="primary"
              disabled={!canApprove || submit.pending}
              onClick={() => void submit.run(row, draft, true)}
            >
              {t("editor.approve")}
            </Button>
          ) : null}
          <Button
            variant={mayApprove ? undefined : "primary"}
            disabled={!canSave || submit.pending}
            onClick={() => void submit.run(row, draft, false)}
          >
            {t(isSource ? "common.save" : "editor.saveDraft")}
          </Button>
        </div>
      ) : (
        <p className="note">{t("editor.notAssigned", { language: languageName(lang) })}</p>
      )}
      <FormError message={submit.error} />
      <p role="status">
        {saved?.at === at && saved.text === draft
          ? t(saved.isShown ? "onPage.shown" : "onPage.later")
          : null}
      </p>
    </>
  );
}
