import { createServerFn } from "@tanstack/react-start";
import { COMMENT_MAX_LENGTH, MAX_MENTIONS } from "@tessera/core/comments";
import type { ProjectActor } from "../guard";
import { guardedProject } from "../guard";
import { fields, flag, idList, language, type ProjectInput, slugOf, text } from "../input";
import { platform } from "../platform";
import { listThreads } from "../repo/comments";
import { listWorkspacePeople } from "../repo/project-people";
import { changeComment, removeComment, say, setClosed } from "../talk";
import { talkAs } from "../talk-as";

const TYPED_LENGTH = COMMENT_MAX_LENGTH * 2;
const THREADS_OF_A_KEY = 100;

const talkOf = ({ project, user }: ProjectActor) =>
  talkAs(project, { kind: "person", id: user.id });

const idOf = (value: unknown) => text(value, "field.comment", 60);
const wordsOf = (body: Record<string, unknown>) => ({
  text: text(body.text, "field.comment", TYPED_LENGTH),
  meant:
    Array.isArray(body.meant) && body.meant.length > 0
      ? idList(body.meant, "field.comment", MAX_MENTIONS)
      : [],
});

export const listThreadsFn = createServerFn({ method: "GET" })
  .validator((input: ProjectInput) => ({
    ...slugOf(input),
    keyId: text(input.keyId, "field.key", 60),
  }))
  .handler(
    guardedProject("comment.list", async ({ data, project, user }) => {
      const query = { keyId: data.keyId, limit: THREADS_OF_A_KEY };
      return (await listThreads(platform.db, project, query, user.id)).threads;
    }),
  );

export const listPeopleFn = createServerFn({ method: "GET" })
  .validator((input: ProjectInput) => slugOf(input))
  .handler(
    guardedProject("comment.list", async ({ project, user }) => {
      const people = await listWorkspacePeople(platform.db, project);
      return people.flatMap(({ id, name, access }) =>
        access === null || id === user.id ? [] : [{ id, name }],
      );
    }),
  );

export const startThreadFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      ...slugOf(input),
      ...wordsOf(body),
      keyId: text(body.keyId, "field.key", 60),
      lang: body.lang === null ? null : language(body.lang, "field.language"),
    };
  })
  .handler(
    guardedProject("comment.write", async ({ data, ...actor }) => {
      const { keyId, lang, ...words } = data;
      return say(talkOf(actor), { ...words, at: { keyId, lang } });
    }),
  );

export const answerThreadFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return { ...slugOf(input), ...wordsOf(body), threadId: idOf(body.threadId) };
  })
  .handler(
    guardedProject("comment.write", async ({ data, ...actor }) => {
      const { threadId, ...words } = data;
      return say(talkOf(actor), { ...words, at: { threadId } });
    }),
  );

export const changeCommentFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return { ...slugOf(input), ...wordsOf(body), commentId: idOf(body.commentId) };
  })
  .handler(
    guardedProject("comment.write", async ({ data, ...actor }) =>
      changeComment(talkOf(actor), data),
    ),
  );

export const deleteCommentFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => ({ ...slugOf(input), commentId: idOf(input.commentId) }))
  .handler(
    guardedProject("comment.write", async ({ data, ...actor }) =>
      removeComment(talkOf(actor), data.commentId, actor.access),
    ),
  );

export const closeThreadFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => ({
    ...slugOf(input),
    threadId: idOf(input.threadId),
    closed: flag(input.closed, "field.closed"),
  }))
  .handler(
    guardedProject("comment.write", async ({ data, ...actor }) =>
      setClosed(talkOf(actor), data, actor.access),
    ),
  );
