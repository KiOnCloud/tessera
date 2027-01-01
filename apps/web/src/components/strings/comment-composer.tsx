import { COMMENT_MAX_LENGTH } from "@tessera/core/comments";
import { type KeyboardEvent, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "~/components/ui/button";
import { matchesShortcut } from "~/hooks/use-shortcut";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { usePeople } from "./comments-data";
import {
  type Mentioned,
  type Mentioning,
  mentionAt,
  peopleFor,
  withMention,
} from "./mention-model";

export type CommentDraft = { text: string; meant: string[] };
export const EMPTY_DRAFT: CommentDraft = { text: "", meant: [] };

type CommentComposerProps = {
  slug: string;
  label: string;
  action: string;
  draft: CommentDraft;
  autoFocus?: boolean;
  onDraft: (draft: CommentDraft) => void;
  onSend: (draft: CommentDraft) => Promise<void>;
  onCancel?: () => void;
};

const focusAtEnd = (node: HTMLTextAreaElement | null) => {
  if (node === null || node.dataset.focused !== undefined) return;
  node.dataset.focused = "";
  node.focus();
  node.setSelectionRange(node.value.length, node.value.length);
};

export function CommentComposer(props: CommentComposerProps) {
  const t = useText();
  const { slug, label, action, draft, onDraft, onSend, onCancel } = props;
  const id = useId();
  const input = useRef<HTMLTextAreaElement | null>(null);
  const [naming, setNaming] = useState<Mentioning | null>(null);
  const [chosen, setChosen] = useState(0);
  const people = usePeople(slug, naming !== null).data ?? [];
  const offered = naming === null ? [] : peopleFor(people, naming.typed);
  const current = offered[Math.min(chosen, offered.length - 1)];
  const { run, pending, error } = useSubmit(async () => {
    setNaming(null);
    await onSend(draft);
  });

  const look = (node: HTMLTextAreaElement) => {
    setNaming(mentionAt(node.value, node.selectionStart));
    setChosen(0);
  };
  const name = (person: Mentioned) => {
    if (naming === null) return;
    const next = withMention(draft.text, naming, person.name);
    flushSync(() => {
      onDraft({ text: next.text, meant: [...draft.meant, person.id] });
      setNaming(null);
    });
    input.current?.focus();
    input.current?.setSelectionRange(next.caret, next.caret);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (matchesShortcut(event, "mod+Enter")) {
      event.preventDefault();
      if (draft.text.trim() !== "" && !pending) void run();
      return;
    }
    if (current === undefined) {
      if (event.key === "Escape" && onCancel !== undefined) {
        event.preventDefault();
        onCancel();
      }
      return;
    }
    const at = offered.indexOf(current);
    if (event.key === "ArrowDown") setChosen((at + 1) % offered.length);
    else if (event.key === "ArrowUp") setChosen((at + offered.length - 1) % offered.length);
    else if (event.key === "Enter" || event.key === "Tab") name(current);
    else if (event.key === "Escape") setNaming(null);
    else return;
    event.preventDefault();
  };

  return (
    <form
      method="post"
      className="comment-form"
      onSubmit={(event) => {
        event.preventDefault();
        void run();
      }}
    >
      <div className="comment-field">
        <textarea
          id={id}
          ref={(node) => {
            input.current = node;
            if (props.autoFocus) focusAtEnd(node);
          }}
          className="comment-input"
          rows={2}
          aria-label={label}
          aria-describedby={`${id}-hint`}
          aria-autocomplete="list"
          aria-controls={current === undefined ? undefined : `${id}-people`}
          aria-activedescendant={current === undefined ? undefined : `${id}-${current.id}`}
          placeholder={label}
          maxLength={COMMENT_MAX_LENGTH}
          value={draft.text}
          onChange={(event) => {
            onDraft({ ...draft, text: event.target.value });
            look(event.target);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => setNaming(null)}
        />
        {current === undefined ? null : (
          <div
            id={`${id}-people`}
            role="listbox"
            className="comment-people"
            aria-label={t("comments.people")}
          >
            {offered.map((person) => (
              <div
                key={person.id}
                id={`${id}-${person.id}`}
                role="option"
                tabIndex={-1}
                aria-selected={person === current}
                onPointerDown={(event) => {
                  event.preventDefault();
                  name(person);
                }}
              >
                {person.name}
              </div>
            ))}
          </div>
        )}
      </div>
      <p id={`${id}-hint`} className="comment-hint">
        {t("comments.hint")}
      </p>
      {error === null ? null : (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="comment-form-actions">
        {onCancel === undefined ? null : (
          <Button className="btn-small" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        )}
        <Button
          type="submit"
          variant="primary"
          className="btn-small"
          disabled={pending || draft.text.trim() === ""}
        >
          {pending ? t("comments.sending") : action}
        </Button>
      </div>
    </form>
  );
}
