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
import type { Project } from "~/server/repo/projects";
import type { HistoryEvent, StringRow } from "~/server/repo/strings";
import { useHistory } from "./board-data";
import { languageTone, statusLine, type TileRef, tileOf } from "./board-model";
import { CheckList } from "./check-list";
import { CloseIcon, SparkIcon } from "./icons";
import { languageName } from "./language-name";
import { MarkedText } from "./marked-text";
import { MemorySuggestions } from "./memory-suggestions";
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
  canManage: boolean;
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

const when = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

function whoOf(event: HistoryEvent): string {
  if (event.origin === "ai")
    return event.actor === null ? "AI draft" : `AI draft, by ${event.actor}`;
  if (event.origin === "import") {
    return event.actor === null ? "Imported" : `Imported by ${event.actor}`;
  }
  if (event.origin === "memory") {
    return event.actor === null ? "From memory" : `From memory, by ${event.actor}`;
  }
  return event.actor ?? "Former member";
}

function History({ slug, at, lang }: { slug: string; at: TileRef; lang: string }) {
  const [opened, setOpened] = useState(false);
  const history = useHistory(slug, at, opened);
  return (
    <details className="history" onToggle={(event) => setOpened(event.currentTarget.open)}>
      <summary>History</summary>
      {history.isPending ? <p className="muted">Loading…</p> : null}
      {history.isError ? <p className="form-error">{history.error.message}</p> : null}
      {history.data?.length === 0 ? <p className="muted">No change yet.</p> : null}
      <ol>
        {history.data?.map((event) => (
          <li key={event.id}>
            <span className="history-meta">
              {whoOf(event)} · {outcomeOf(event)} ·{" "}
              <time dateTime={new Date(event.at).toISOString()}>
                {when.format(new Date(event.at))}
              </time>
            </span>
            <span lang={lang}>{event.text}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}

const outcomeOf = (event: { text: string; status: string }) =>
  event.text === "" ? "Cleared" : event.status === "approved" ? "Approved" : "To review";

export function EditorPanel(props: EditorPanelProps) {
  const { open, project, at, row, terms, mayTranslate, mayReview, canManage, hasNext, notice, ai } =
    props;
  const fieldId = useId();

  if (at === null || row === null) {
    return <aside className="editor" data-open="false" aria-label="Translation editor" inert />;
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
      aria-label="Translation editor"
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
            aria-label="Close editor"
            onClick={props.onClose}
          >
            <CloseIcon />
          </button>
        </header>
        <div key={`${at.keyId}:${at.lang}:${props.focusKey}`} className="editor-body">
          <p className="editor-status">{statusLine(tile)}</p>
          <div>
            <div className="editor-section-head">
              <p className="editor-section-title">Source</p>
              {canManage ? (
                <Button className="btn-small" onClick={props.onEditSource}>
                  Edit source
                </Button>
              ) : null}
            </div>
            <p className="editor-source">
              <MarkedText text={row.sourceText} marks={findMarks(row.sourceText, terms, syntax)} />
            </p>
            {row.context === null ? null : <p className="editor-context">{row.context}</p>}
          </div>
          <div>
            <div className="editor-section-head">
              <label className="editor-section-title" htmlFor={fieldId}>
                Translation
              </label>
              {offersAi ? (
                <Button
                  className="btn-small"
                  disabled={ai.drafting || ai.blocked !== null}
                  title={ai.blocked ?? undefined}
                  onClick={props.onDraft}
                >
                  <SparkIcon />
                  {ai.drafting ? "Drafting…" : "Draft with AI"}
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
              placeholder="Type the translation"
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
            <p className="muted">Type a translation to see its checks.</p>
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
                Save draft
              </Button>
              {mayReview ? (
                <Button
                  variant="primary"
                  className="editor-approve"
                  disabled={!canApprove}
                  onClick={() => props.onApprove(draft)}
                >
                  {settled ? "Approved" : hasNext ? "Approve and next" : "Approve"}
                </Button>
              ) : (
                <p className="note">A reviewer approves it.</p>
              )}
            </div>
          ) : (
            <p className="note">You are not assigned to translate {languageName(at.lang)}.</p>
          )}
          <p className="form-error" role="alert">
            {notice ?? ai?.failure ?? null}
          </p>
          <History slug={project.slug} at={at} lang={at.lang} />
        </div>
      </div>
    </aside>
  );
}
