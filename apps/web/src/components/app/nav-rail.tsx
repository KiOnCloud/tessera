import { Link, useParams } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { can } from "~/server/authz";
import type { AppContext } from "~/server/functions/account";
import { BrandMark } from "./brand-mark";
import {
  ActivityIcon,
  ChecksIcon,
  FilesIcon,
  GlossaryIcon,
  OverviewIcon,
  ProjectsIcon,
  SettingsIcon,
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
  const params = { slug };
  return (
    <nav className="rail-group" aria-label="Project">
      <Link to="/p/$slug/strings" params={params} className="rail-link" activeProps={current}>
        <RailLabel icon={<StringsIcon />}>Strings</RailLabel>
      </Link>
      <Link to="/p/$slug/overview" params={params} className="rail-link" activeProps={current}>
        <RailLabel icon={<OverviewIcon />}>Overview</RailLabel>
      </Link>
      <Link to="/p/$slug/glossary" params={params} className="rail-link" activeProps={current}>
        <RailLabel icon={<GlossaryIcon />}>Glossary</RailLabel>
      </Link>
      <Link to="/p/$slug/checks" params={params} className="rail-link" activeProps={current}>
        <RailLabel icon={<ChecksIcon />}>Checks</RailLabel>
      </Link>
      {showsFiles ? (
        <Link to="/p/$slug/files" params={params} className="rail-link" activeProps={current}>
          <RailLabel icon={<FilesIcon />}>Files</RailLabel>
        </Link>
      ) : null}
      <Link to="/p/$slug/activity" params={params} className="rail-link" activeProps={current}>
        <RailLabel icon={<ActivityIcon />}>Activity</RailLabel>
      </Link>
      <Link to="/p/$slug/settings" params={params} className="rail-link" activeProps={current}>
        <RailLabel icon={<SettingsIcon />}>Settings</RailLabel>
      </Link>
    </nav>
  );
}

export function NavRail({ app }: { app: AppContext }) {
  const { slug } = useParams({ strict: false });
  const project = app.projects.find((entry) => entry.slug === slug);

  return (
    <div className="rail">
      <Link to="/" className="rail-brand" aria-label="Tessera">
        <BrandMark />
      </Link>
      {project !== undefined && app.active !== null ? (
        <ProjectLinks slug={project.slug} showsFiles={can(app.active.role, "file.import")} />
      ) : null}
      <nav className="rail-group" aria-label="Main">
        <Link to="/" className="rail-link" activeProps={current} activeOptions={{ exact: true }}>
          <RailLabel icon={<ProjectsIcon />}>Projects</RailLabel>
        </Link>
        {app.active ? (
          <Link to="/team" className="rail-link" activeProps={current}>
            <RailLabel icon={<TeamIcon />}>Team</RailLabel>
          </Link>
        ) : null}
      </nav>
    </div>
  );
}
