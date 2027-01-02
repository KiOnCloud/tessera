import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { AuthCard } from "~/components/app/auth-card";
import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { stopEmailsFn } from "~/server/functions/notifications";

export const Route = createFileRoute("/stop-emails")({
  validateSearch: (search: Record<string, unknown>): { for: string; emails?: "guide" } => ({
    for: typeof search.for === "string" ? search.for : "",
    ...(search.emails === "guide" ? { emails: "guide" } : {}),
  }),
  component: StopEmailsPage,
});

function StopEmailsPage() {
  const t = useText();
  const { for: token, emails } = Route.useSearch();
  const isGuide = emails === "guide";
  const [stopped, setStopped] = useState(false);
  const { run, pending, error } = useSubmit(async () => {
    await stopEmailsFn({ data: { token, emails: emails ?? "comments" } });
    setStopped(true);
  });

  return (
    <AuthCard title={t(isGuide ? "stopEmails.guideTitle" : "stopEmails.title")}>
      <p className="auth-note" role="status">
        {stopped
          ? t(isGuide ? "stopEmails.guideDone" : "stopEmails.done")
          : t(isGuide ? "stopEmails.guideAbout" : "stopEmails.about")}
      </p>
      {stopped ? null : (
        <>
          <FormError message={error} />
          <Button
            variant="primary"
            className="btn-large"
            disabled={pending}
            onClick={() => void run()}
          >
            {t("stopEmails.stop")}
          </Button>
        </>
      )}
      <p className="auth-links">
        <Link to="/account">{t("profile.title")}</Link>
      </p>
    </AuthCard>
  );
}
