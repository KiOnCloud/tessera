import { Link, useParams } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useText } from "~/hooks/use-text";
import { allows } from "~/server/authz";
import type { AppContext } from "~/server/functions/account";
import { BrandMark } from "./brand-mark";
import {
  ActivityIcon,
  ChecksIcon,
  FilesIcon,
  GlossaryIcon,
  OverviewIcon,
  PlanIcon,
  ProjectsIcon,
  PublishingIcon,
  SettingsIcon,
  StatusIcon,
  StringsIcon,
  TeamIcon,
} from "./nav-icons";

const current = { "aria-current": "page" } as const;

function RailLabel({ icon, children }: { icon: ReactNode; children: string }) {
  return (
    <>
      <span className="rail-mark">{icon}</span>
      <span className="rail-name">{children}</span>
    </>
  );
}

function ProjectLinks({ slug, showsFiles }: { slug: string; showsFiles: boolean }) {
  const t = useText();
  const params = { slug };
  return (
    <nav className="rail-group" aria-label={t("nav.project")}>
      <Link to="/p/$slug/strings" params={params} className="rail-link" activeProps={current}>
        <RailLabel icon={<StringsIcon />}>{t("nav.strings")}</RailLabel>
      </Link>
      <Link to="/p/$slug/overview" params={params} className="rail-link" activeProps={current}>
        <RailLabel icon={<OverviewIcon />}>{t("nav.overview")}</RailLabel>
      </Link>
      <Link to="/p/$slug/glossary" params={params} className="rail-link" activeProps={current}>
        <RailLabel icon={<GlossaryIcon />}>{t("nav.glossary")}</RailLabel>
      </Link>
      <Link to="/p/$slug/checks" params={params} className="rail-link" activeProps={current}>
        <RailLabel icon={<ChecksIcon />}>{t("nav.checks")}</RailLabel>
      </Link>
      {showsFiles ? (
        <Link to="/p/$slug/files" params={params} className="rail-link" activeProps={current}>
          <RailLabel icon={<FilesIcon />}>{t("nav.files")}</RailLabel>
        </Link>
      ) : null}
      {showsFiles ? (
        <Link to="/p/$slug/publishing" params={params} className="rail-link" activeProps={current}>
          <RailLabel icon={<PublishingIcon />}>{t("nav.publishing")}</RailLabel>
        </Link>
      ) : null}
      <Link to="/p/$slug/activity" params={params} className="rail-link" activeProps={current}>
        <RailLabel icon={<ActivityIcon />}>{t("nav.activity")}</RailLabel>
      </Link>
      <Link to="/p/$slug/settings" params={params} className="rail-link" activeProps={current}>
        <RailLabel icon={<SettingsIcon />}>{t("nav.settings")}</RailLabel>
      </Link>
    </nav>
  );
}

export function NavRail({ app }: { app: AppContext }) {
  const t = useText();
  const { slug } = useParams({ strict: false });
  const project = app.projects.find((entry) => entry.slug === slug);

  return (
    <div className="rail">
      <Link to="/" className="rail-brand" aria-label="Tessera">
        <BrandMark />
      </Link>
      {project !== undefined && app.active !== null ? (
        <ProjectLinks slug={project.slug} showsFiles={allows(project.access, "edit")} />
      ) : null}
      <nav className="rail-group" aria-label={t("nav.main")}>
        <Link to="/" className="rail-link" activeProps={current} activeOptions={{ exact: true }}>
          <RailLabel icon={<ProjectsIcon />}>{t("nav.projects")}</RailLabel>
        </Link>
        {app.active ? (
          <Link to="/team" className="rail-link" activeProps={current}>
            <RailLabel icon={<TeamIcon />}>{t("nav.team")}</RailLabel>
          </Link>
        ) : null}
        {app.active && app.features.includes("billing") ? (
          <Link to="/plan" className="rail-link" activeProps={current}>
            <RailLabel icon={<PlanIcon />}>{t("nav.plan")}</RailLabel>
          </Link>
        ) : null}
        {app.statusUrl === null ? null : (
          <a href={app.statusUrl} className="rail-link">
            <RailLabel icon={<StatusIcon />}>{t("nav.status")}</RailLabel>
          </a>
        )}
      </nav>
    </div>
  );
}
