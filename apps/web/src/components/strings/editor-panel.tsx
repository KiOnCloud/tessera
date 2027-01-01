import {
  blockingErrors,
  findMarks,
  type GlossaryTerm,
  syntaxForFormat,
} from "@tessera/core/qa/index";
import { approve, saveDraft, tileStatus } from "@tessera/core/status";
import { useId, useState } from "react";
import { Button } from "~/components/ui/button";
import { LanguageBadge } from "~/components/ui/language-badge";
import { matchesShortcut } from "~/hooks/use-shortcut";
import { useFormats, useText } from "~/hooks/use-text";
import type { TextKey, Translate } from "~/i18n/text";
import { type Access, allows } from "~/server/authz";
import type { Project } from "~/server/repo/projects";
import type { HistoryEvent, StringRow } from "~/server/repo/strings";
import { useHistory } from "./board-data";
import { languageTone, statusLine, type TileRef, tileOf } from "./board-model";
import { CheckList } from "./check-list";
import { EMPTY_DRAFT } from "./comment-composer";
import { type CommentDrafts, CommentThreads } from "./comment-threads";
import { CloseIcon, SparkIcon } from "./icons";
import { languageName } from "./language-name";
import { MarkedText } from "./marked-text";
import { MemorySuggestions } from "./memory-suggestions";
import { Screenshots } from "./screenshots";
import { checksOf } from "./tile-checks";

type EditorPanelProps = {
  open: boolean;
  focusKey: number;
  project: Project;
  at: TileRef | null;
  row: StringRow | null;
  terms: readonly GlossaryTerm[];
  mayTranslate: boolean;
  mayReview: boolean;
  access: Access;
  linkedThread: string | null;
  hasNext: boolean;
  notice: string | null;
  typed: string | null;
  ai: EditorAi | null;
  onDraft: () => void;
  onType: (text: string) => void;
  onClose: () => void;
  onSave: (text: string) => void;
  onApprove: (text: string) => void;
  onEditSource: () => void;
};

export type EditorAi = { drafting: boolean; blocked: string | null; failure: string | null };

const focusWhenShown = (node: HTMLTextAreaElement | null) => node?.focus({ preventScroll: true });

function whoOf(t: Translate, { origin, actor }: HistoryEvent): string {
  if (origin === "ai" || origin === "import" || origin === "memory") {
    return actor === null ? t(`history.${origin}`) : t(`history.${origin}By`, { name: actor });
  }
  return actor ?? t("history.someone");
}

function History({ slug, at, lang }: { slug: string; at: TileRef; lang: string }) {
  const t = useText();
  const { moment } = useFormats();
  const [opened, setOpened] = useState(false);
  const history = useHistory(slug, at, opened);
  return (
    <details className="history" onToggle={(event) => setOpened(event.currentTarget.open)}>
      <summary>{t("history.heading")}</summary>
      {history.isPending ? <p className="muted">{t("common.loading")}</p> : null}
      {history.isError ? <p className="form-error">{history.error.message}</p> : null}
      {history.data?.length === 0 ? <p className="muted">{t("history.none")}</p> : null}
      <ol>
        {history.data?.map((event) => (
          <li key={event.id}>
            <span className="history-meta">
              {whoOf(t, event)}
              {event.model === null ? null : ` (${event.model})`} · {t(outcomeOf(event))} ·{" "}
              <time dateTime={new Date(event.at).toISOString()}>{moment(new Date(event.at))}</time>
            </span>
            <span lang={lang}>{event.text}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}

const outcomeOf = (event: { text: string; status: string }): TextKey =>
  event.text === ""
    ? "history.cleared"
    : event.status === "approved"
      ? "status.approved"
      : "status.review";

export function EditorPanel(props: EditorPanelProps) {
  const t = useText();
  const { open, project, at, row, terms, mayTranslate, mayReview, access, hasNext, notice, ai } =
    props;
  const canManage = allows(access, "edit");
  const fieldId = useId();
  const [commentDrafts, setCommentDrafts] = useState<CommentDrafts>({});

  if (at === null || row === null) {
    return <aside className="editor" data-open="false" aria-label={t("editor.label")} inert />;
  }

  const tile = tileOf(row, at.lang);
  const draft = props.typed ?? tile?.text ?? "";
  const syntax = syntaxForFormat(project.fileFormat);
  const checks = checksOf(project, row, { lang: at.lang, text: draft }, terms);
  const saved = saveDraft(tile, draft);
  const approved = approve(tile, {
    text: draft,
    allowed: mayReview,
    blockingErrors: blockingErrors(checks),
  });
  const canSave = mayTranslate && saved.ok && saved.history.length > 0;
  const canApprove = approved.ok && approved.history.length > 0;
  const settled = tileStatus(tile) === "approved" && draft === tile?.text;
  const offersAi = ai !== null && mayTranslate && tileStatus(tile) !== "approved";

  return (
    <aside
      className="editor"
      data-open={open}
      aria-label={t("editor.label")}
      inert={!open}
      data-tone={languageTone(project.languages, at.lang)}
    >
      <div className="editor-card">
        <header className="editor-head">
          <LanguageBadge lang={at.lang} tone={languageTone(project.languages, at.lang)} />
          <div>
            <p className="editor-language" lang={at.lang}>
              {languageName(at.lang)}
            </p>
            <p className="editor-key">{row.name}</p>
          </div>
          <button
            type="button"
            className="editor-close"
            aria-label={t("editor.close")}
            onClick={props.onClose}
          >
            <CloseIcon />
          </button>
        </header>
        <div key={`${at.keyId}:${at.lang}:${props.focusKey}`} className="editor-body">
          <p className="editor-status">{statusLine(t, tile)}</p>
          <div>
            <div className="editor-section-head">
              <p className="editor-section-title">{t("strings.source")}</p>
              {canManage ? (
                <Button className="btn-small" onClick={props.onEditSource}>
                  {t("editor.editSource")}
                </Button>
              ) : null}
            </div>
            <p className="editor-source">
              <MarkedText text={row.sourceText} marks={findMarks(row.sourceText, terms, syntax)} />
            </p>
            {row.context === null ? null : <p className="editor-context">{row.context}</p>}
          </div>
          <Screenshots slug={project.slug} keyId={at.keyId} mayEdit={canManage} enabled={open} />
          <div>
            <div className="editor-section-head">
              <label className="editor-section-title" htmlFor={fieldId}>
                {t("common.translation")}
              </label>
              {offersAi ? (
                <Button
                  className="btn-small"
                  disabled={ai.drafting || ai.blocked !== null}
                  title={ai.blocked ?? undefined}
                  onClick={props.onDraft}
                >
                  <SparkIcon />
                  {ai.drafting ? t("ai.drafting") : t("ai.draftWithAi")}
                </Button>
              ) : null}
            </div>
            {offersAi && ai.blocked !== null ? (
              <p className="editor-ai-note">{ai.blocked}</p>
            ) : null}
            <textarea
              id={fieldId}
              className="editor-input"
              rows={4}
              lang={at.lang}
              value={draft}
              readOnly={!mayTranslate}
              placeholder={t("editor.placeholder")}
              ref={open ? focusWhenShown : undefined}
              onChange={(event) => props.onType(event.target.value)}
              onKeyDown={(event) => {
                if (!matchesShortcut(event, "mod+Enter") || !canApprove) return;
                event.preventDefault();
                props.onApprove(draft);
              }}
            />
          </div>
          {draft.trim() === "" ? (
            <p className="muted">{t("editor.seeChecks")}</p>
          ) : (
            <CheckList
              checks={checks}
              onFix={mayTranslate ? props.onType : null}
              ignore={
                mayTranslate && draft === tile?.text
                  ? { slug: project.slug, at, mayIgnoreErrors: canManage }
                  : null
              }
            />
          )}
          {mayTranslate ? (
            <MemorySuggestions
              slug={project.slug}
              at={at}
              source={row.sourceText}
              draft={draft}
              enabled={open}
              onUse={props.onType}
            />
          ) : null}
          {mayTranslate ? (
            <div className="editor-actions">
              <Button
                className="editor-save"
                disabled={!canSave}
                onClick={() => props.onSave(draft)}
              >
                {t("editor.saveDraft")}
              </Button>
              {mayReview ? (
                <Button
                  variant="primary"
                  className="editor-approve"
                  disabled={!canApprove}
                  onClick={() => props.onApprove(draft)}
                >
                  {settled
                    ? t("status.approved")
                    : hasNext
                      ? t("editor.approveNext")
                      : t("editor.approve")}
                </Button>
              ) : (
                <p className="note">{t("editor.reviewerApproves")}</p>
              )}
            </div>
          ) : (
            <p className="note">{t("editor.notAssigned", { language: languageName(at.lang) })}</p>
          )}
          <p className="form-error" role="alert">
            {notice ?? ai?.failure ?? null}
          </p>
          <CommentThreads
            slug={project.slug}
            at={at}
            access={access}
            enabled={open}
            linked={props.linkedThread}
            drafts={commentDrafts}
            onDraft={(name, draft) =>
              setCommentDrafts(({ [name]: _replaced, ...others }) =>
                draft === EMPTY_DRAFT ? others : { ...others, [name]: draft },
              )
            }
          />
          <History slug={project.slug} at={at} lang={at.lang} />
        </div>
      </div>
    </aside>
  );
}
