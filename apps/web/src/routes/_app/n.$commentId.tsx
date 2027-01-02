import { createFileRoute, redirect } from "@tanstack/react-router";
import { defaultLanguages } from "~/components/strings/board-model";
import { useText } from "~/hooks/use-text";
import { openCommentFn } from "~/server/functions/notifications";
import { getProjectFn } from "~/server/functions/projects";

const messageOf = (error: unknown) => (error instanceof Error ? error.message : null);

export const Route = createFileRoute("/_app/n/$commentId")({
  loader: async ({ params }) => {
    const found = await openCommentFn({ data: { commentId: params.commentId } }).catch(
      (error: unknown) => ({ failure: messageOf(error) }),
    );
    if ("failure" in found) return found;
    const { slug, keyId, threadId } = found;
    const { project, access } = await getProjectFn({ data: { slug } });
    const shown = defaultLanguages(project.languages, access.languages ?? []);
    const lang = found.lang ?? shown[0];
    throw redirect({
      to: "/p/$slug/strings",
      params: { slug },
      search: {
        ...(lang === undefined || shown.includes(lang)
          ? {}
          : { langs: [...shown, lang].join(",") }),
        ...(lang === undefined ? {} : { key: keyId, lang, thread: threadId }),
      },
      replace: true,
    });
  },
  component: CommentGonePage,
});

function CommentGonePage() {
  const t = useText();
  const { failure } = Route.useLoaderData();
  return (
    <main className="page">
      <section className="card">
        <h1>{t("comments.title")}</h1>
        <p className="muted">{failure ?? t("common.somethingWrong")}</p>
      </section>
    </main>
  );
}
