import { createFileRoute } from "@tanstack/react-router";
import { AuthCard } from "~/components/app/auth-card";
import { ApprovalForm } from "~/components/connect/approval-form";
import { NoWorkspace } from "~/components/connect/no-workspace";
import { NEVER_FRAMED, requireSignedIn } from "~/components/connect/page-rules";
import { RichText } from "~/components/ui/rich-text";
import { useText } from "~/hooks/use-text";
import { ASK_PROBLEMS, type AskProblem } from "~/server/connect/problems";
import type { Destination } from "~/server/connect/redirect-address";
import { decideAskingFn, readAskingFn } from "~/server/functions/connections";

const problemOf = (given: unknown) => ASK_PROBLEMS.find((known) => known === given);

export const Route = createFileRoute("/connect")({
  validateSearch: (search: Record<string, unknown>): { request?: string; problem?: AskProblem } => {
    const problem = problemOf(search.problem);
    return {
      ...(typeof search.request === "string" ? { request: search.request } : {}),
      ...(problem === undefined ? {} : { problem }),
    };
  },
  headers: () => NEVER_FRAMED,
  beforeLoad: requireSignedIn,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps: { request } }) =>
    request === undefined
      ? null
      : readAskingFn({ data: { request } }).then(
          (asking) => ({ asking, failed: null }),
          (error: unknown) => ({
            asking: null,
            failed: error instanceof Error ? error.message : String(error),
          }),
        ),
  component: ConnectPage,
});

function Goes({ to }: { to: Destination }) {
  const t = useText();
  const strong = { strong: (text: string) => <strong>{text}</strong> };
  if (to.kind === "computer") return <p className="auth-note">{t("connect.toComputer")}</p>;
  return (
    <p className="auth-note">
      <RichText
        id={to.kind === "site" ? "connect.toSite" : "connect.toApp"}
        values={{ name: to.name }}
        parts={strong}
      />
    </p>
  );
}

function ConnectPage() {
  const t = useText();
  const { app } = Route.useRouteContext();
  const { request, problem = "request" } = Route.useSearch();
  const read = Route.useLoaderData();

  if (request === undefined || read === null || read.asking === null) {
    return (
      <AuthCard title={t("connect.failed.title")}>
        <p className="auth-note" role="alert">
          {read === null ? t(`connect.problem.${problem}`) : read.failed}
        </p>
        <p className="auth-note">{t("connect.failed.again")}</p>
      </AuthCard>
    );
  }
  if (app.active === null) return <NoWorkspace />;
  const { asking } = read;
  return (
    <AuthCard title={t("connect.title", { name: asking.name })}>
      <p className="auth-note">
        <RichText
          id="connect.about"
          values={{ name: asking.name, email: app.user.email }}
          parts={{ strong: (text) => <strong>{text}</strong> }}
        />
      </p>
      <Goes to={asking.destination} />
      <ApprovalForm
        asked={asking.scopes}
        workspaces={app.workspaces}
        activeWorkspaceId={app.active.workspaceId}
        onDecide={async (choice) => {
          const { location } = await decideAskingFn({ data: { request, choice } });
          window.location.assign(location);
        }}
      />
    </AuthCard>
  );
}
