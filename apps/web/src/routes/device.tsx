import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { AuthCard } from "~/components/app/auth-card";
import { ApprovalForm } from "~/components/connect/approval-form";
import { NoWorkspace } from "~/components/connect/no-workspace";
import { NEVER_FRAMED, requireSignedIn } from "~/components/connect/page-rules";
import { Button } from "~/components/ui/button";
import { Field, FormError } from "~/components/ui/field";
import { RichText } from "~/components/ui/rich-text";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import type { Asking } from "~/server/connect/decide";
import { decideLoginFn, readLoginFn } from "~/server/functions/connections";

export const Route = createFileRoute("/device")({
  validateSearch: (search: Record<string, unknown>): { code?: string } =>
    typeof search.code === "string" ? { code: search.code } : {},
  headers: () => NEVER_FRAMED,
  beforeLoad: requireSignedIn,
  component: DevicePage,
});

function DevicePage() {
  const t = useText();
  const { app } = Route.useRouteContext();
  const { code = "" } = Route.useSearch();
  const [asking, setAsking] = useState<(Asking & { code: string }) | null>(null);
  const [approved, setApproved] = useState<boolean | null>(null);
  const find = useSubmit(async (form: HTMLFormElement) => {
    const given = String(new FormData(form).get("code"));
    setAsking(await readLoginFn({ data: { code: given } }));
  });

  if (app.active === null) return <NoWorkspace />;
  if (approved !== null) {
    return (
      <AuthCard title={approved ? t("device.approved") : t("device.denied")}>
        <p className="auth-note" role="status">
          {approved ? t("device.approvedAbout") : t("device.deniedAbout")}
        </p>
      </AuthCard>
    );
  }
  if (asking === null) {
    return (
      <AuthCard title={t("device.title")}>
        <p className="auth-note">{t("device.about")}</p>
        <form
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            void find.run(event.currentTarget);
          }}
        >
          <Field
            label={t("device.code")}
            name="code"
            required
            maxLength={12}
            defaultValue={code}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            hint={t("device.codeHint")}
          />
          <FormError message={find.error} />
          <Button type="submit" variant="primary" className="btn-large" disabled={find.pending}>
            {t("device.next")}
          </Button>
        </form>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={t("device.askTitle")}>
      <p className="auth-note">
        <RichText
          id="device.ask"
          values={{ name: asking.name, email: app.user.email, code: asking.code }}
          parts={{ strong: (text) => <strong>{text}</strong> }}
        />
      </p>
      <p className="note">{t("device.warning")}</p>
      <ApprovalForm
        asked={asking.scopes}
        workspaces={app.workspaces}
        activeWorkspaceId={app.active.workspaceId}
        onDecide={async (choice) => {
          const decided = await decideLoginFn({ data: { code: asking.code, choice } });
          setApproved(decided.approved);
        }}
      />
    </AuthCard>
  );
}
