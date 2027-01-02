import { useState } from "react";
import { Button } from "~/components/ui/button";
import { useSubmit } from "~/hooks/use-submit";
import { useFormats, useText } from "~/hooks/use-text";
import { type Access, allows, mayTranslate } from "~/server/authz";
import {
  answerThreadFn,
  changeCommentFn,
  closeThreadFn,
  deleteCommentFn,
  startThreadFn,
} from "~/server/functions/comments";
import type { CommentView, Thread } from "~/server/repo/comments";
import { speakerName, spokenText } from "~/server/speech";
import type { TileRef } from "./board-model";
import { CommentComposer, type CommentDraft, EMPTY_DRAFT } from "./comment-composer";
import { useRefreshComments, useThreads } from "./comments-data";
import { languageName } from "./language-name";
import { Spoken } from "./spoken";

export type CommentDrafts = Readonly<Record<string, CommentDraft>>;

type CommentThreadsProps = {
  slug: string;
  at: TileRef;
  access: Access;
  enabled: boolean;
  linked: string | null;
  drafts: CommentDrafts;
  onDraft: (name: string, draft: CommentDraft) => void;
};

type Said = { outside: string[]; unclear: string[] };
type Shared = CommentThreadsProps & {
  heard: (said: Said) => void;
  refresh: () => Promise<void>;
};

const showLinked = (node: HTMLElement | null) => node?.scrollIntoView({ block: "center" });

function CommentLine({ comment, shared }: { comment: CommentView; shared: Shared }) {
  const t = useText();
  const { moment } = useFormats();
  const { slug, access, drafts, onDraft, heard, refresh } = shared;
  const [changing, setChanging] = useState(false);
  const draftName = `change:${comment.id}`;
  const remove = useSubmit(async () => {
    await deleteCommentFn({ data: { slug, commentId: comment.id } });
    await refresh();
  });
  const stop = () => {
    setChanging(false);
    onDraft(draftName, EMPTY_DRAFT);
  };

  if (comment.parts.length === 0) {
    return <li className="comment muted">{t("comments.deleted")}</li>;
  }
  return (
    <li className="comment" id={`comment-${comment.id}`}>
      <p className="comment-meta">
        <strong>{speakerName(t, comment.by)}</strong>{" "}
        <time dateTime={new Date(comment.createdAt).toISOString()}>
          {moment(new Date(comment.createdAt))}
        </time>
        {comment.editedAt === null ? null : <> · {t("comments.edited")}</>}
      </p>
      {changing ? (
        <CommentComposer
          slug={slug}
          label={t("comments.changeText")}
          action={t("common.save")}
          draft={drafts[draftName] ?? EMPTY_DRAFT}
          autoFocus
          onDraft={(draft) => onDraft(draftName, draft)}
          onCancel={stop}
          onSend={async (draft) => {
            heard(await changeCommentFn({ data: { slug, commentId: comment.id, ...draft } }));
            await refresh();
            stop();
          }}
        />
      ) : (
        <p className="comment-text">
          <Spoken parts={comment.parts} />
        </p>
      )}
      {changing || !(comment.yours || allows(access, "manage")) ? null : (
        <div className="comment-actions">
          {comment.yours ? (
            <button
              type="button"
              className="link-button"
              onClick={() => {
                onDraft(draftName, { text: spokenText(t, comment.parts), meant: [] });
                setChanging(true);
              }}
            >
              {t("comments.change")}
            </button>
          ) : null}
          <button
            type="button"
            className="link-button"
            disabled={remove.pending}
            onClick={() => void remove.run()}
          >
            {t("comments.delete")}
          </button>
        </div>
      )}
      {remove.error === null ? null : (
        <p className="form-error" role="alert">
          {remove.error}
        </p>
      )}
    </li>
  );
}

function ThreadCard({ thread, shared }: { thread: Thread; shared: Shared }) {
  const t = useText();
  const { slug, access, linked, drafts, onDraft, heard, refresh } = shared;
  const [answering, setAnswering] = useState(false);
  const draftName = `answer:${thread.id}`;
  const about =
    thread.lang === null
      ? t("comments.aboutString")
      : t("comments.aboutLanguage", { language: languageName(thread.lang) });
  const closed = thread.closedAt !== null;
  const mayClose =
    thread.comments[0]?.yours === true ||
    (thread.lang === null ? allows(access, "edit") : mayTranslate(access, thread.lang));
  const close = useSubmit(async () => {
    await closeThreadFn({ data: { slug, threadId: thread.id, closed: !closed } });
    await refresh();
  });
  const stop = () => {
    setAnswering(false);
    onDraft(draftName, EMPTY_DRAFT);
  };

  return (
    <article
      className="thread"
      aria-label={about}
      data-closed={closed}
      data-linked={linked === thread.id}
      ref={linked === thread.id ? showLinked : undefined}
    >
      <p className="thread-about">
        {about}
        {thread.closedBy === null ? null : (
          <> · {t("comments.closedBy", { name: speakerName(t, thread.closedBy) })}</>
        )}
      </p>
      <ol className="thread-comments">
        {thread.comments.map((comment) => (
          <CommentLine key={comment.id} comment={comment} shared={shared} />
        ))}
      </ol>
      {answering ? (
        <CommentComposer
          slug={slug}
          label={t("comments.writeAnswer")}
          action={t("comments.sendAnswer")}
          draft={drafts[draftName] ?? EMPTY_DRAFT}
          autoFocus
          onDraft={(draft) => onDraft(draftName, draft)}
          onCancel={stop}
          onSend={async (draft) => {
            heard(await answerThreadFn({ data: { slug, threadId: thread.id, ...draft } }));
            await refresh();
            stop();
          }}
        />
      ) : (
        <div className="thread-actions">
          <Button className="btn-small" onClick={() => setAnswering(true)}>
            {t("comments.answer")}
          </Button>
          {mayClose ? (
            <Button className="btn-small" disabled={close.pending} onClick={() => void close.run()}>
              {closed ? t("comments.reopen") : t("comments.close")}
            </Button>
          ) : null}
        </div>
      )}
      {close.error === null ? null : (
        <p className="form-error" role="alert">
          {close.error}
        </p>
      )}
    </article>
  );
}

const WHOLE = "string";
const ONE = "language";

export function CommentThreads(props: CommentThreadsProps) {
  const t = useText();
  const { slug, at, enabled, linked, drafts, onDraft } = props;
  const threads = useThreads(slug, at.keyId, enabled);
  const refresh = useRefreshComments(slug, at.keyId);
  const [said, setSaid] = useState<Said | null>(null);
  const [about, setAbout] = useState(ONE);
  const here = (threads.data ?? []).filter(({ lang }) => lang === null || lang === at.lang);
  const open = here.filter(({ closedAt }) => closedAt === null);
  const closed = here.filter(({ closedAt }) => closedAt !== null);
  const [showsClosed, setShowsClosed] = useState(false);
  const closedShown = showsClosed || closed.some(({ id }) => id === linked);
  const shared: Shared = { ...props, heard: setSaid, refresh };
  const draftName = `new:${at.keyId}:${at.lang}`;

  return (
    <section className="comments" aria-label={t("comments.title")}>
      <p className="editor-section-title">{t("comments.title")}</p>
      {threads.isError ? <p className="form-error">{threads.error.message}</p> : null}
      {threads.data !== undefined && here.length === 0 ? (
        <p className="muted">{t("comments.none")}</p>
      ) : null}
      {open.map((thread) => (
        <ThreadCard key={thread.id} thread={thread} shared={shared} />
      ))}
      {closed.length === 0 ? null : closedShown ? (
        closed.map((thread) => <ThreadCard key={thread.id} thread={thread} shared={shared} />)
      ) : (
        <button type="button" className="link-button" onClick={() => setShowsClosed(true)}>
          {t("comments.showClosed", { count: closed.length })}
        </button>
      )}
      <div className="comment-new">
        <select
          className="comment-about"
          aria-label={t("comments.about")}
          value={about}
          onChange={(event) => setAbout(event.target.value)}
        >
          <option value={ONE}>
            {t("comments.aboutLanguage", { language: languageName(at.lang) })}
          </option>
          <option value={WHOLE}>{t("comments.aboutString")}</option>
        </select>
        <CommentComposer
          slug={slug}
          label={t("comments.write")}
          action={t("comments.send")}
          draft={drafts[draftName] ?? EMPTY_DRAFT}
          onDraft={(draft) => onDraft(draftName, draft)}
          onSend={async (draft) => {
            const lang = about === WHOLE ? null : at.lang;
            setSaid(await startThreadFn({ data: { slug, keyId: at.keyId, lang, ...draft } }));
            onDraft(draftName, EMPTY_DRAFT);
            await refresh();
          }}
        />
      </div>
      <div role="status">
        {said === null || said.outside.length === 0 ? null : (
          <p className="note">{t("comments.outside", { names: said.outside.join(", ") })}</p>
        )}
        {said === null || said.unclear.length === 0 ? null : (
          <p className="note">{t("comments.unclear", { names: said.unclear.join(", ") })}</p>
        )}
      </div>
    </section>
  );
}
