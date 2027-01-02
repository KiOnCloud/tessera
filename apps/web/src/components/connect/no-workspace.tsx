import { Link } from "@tanstack/react-router";
import { AuthCard } from "~/components/app/auth-card";
import { useText } from "~/hooks/use-text";

export function NoWorkspace() {
  const t = useText();
  return (
    <AuthCard title={t("connect.noWorkspace.title")}>
      <p className="auth-note">{t("connect.noWorkspace.about")}</p>
      <p className="auth-links">
        <Link to="/workspaces/new">{t("connect.noWorkspace.create")}</Link>
      </p>
    </AuthCard>
  );
}
