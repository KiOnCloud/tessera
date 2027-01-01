import { createFileRoute, getRouteApi, Link } from "@tanstack/react-router";
import type { CSSProperties } from "react";
import { languageTone } from "~/components/strings/board-model";
import { languageName } from "~/components/strings/language-name";
import { LanguageBadge } from "~/components/ui/language-badge";
import { getCoverageFn } from "~/server/functions/projects";
import type { Coverage } from "~/server/repo/strings";

const projectRoute = getRouteApi("/_app/p/$slug");

export const Route = createFileRoute("/_app/p/$slug/overview")({
  loader: ({ params }) => getCoverageFn({ data: { slug: params.slug } }),
  component: ProjectOverview,
});

function nextStep(entry: Coverage): { label: string; status?: "missing" | "review" } {
  if (entry.missing > 0) return { label: `${entry.missing} missing`, status: "missing" };
  if (entry.review > 0) return { label: `Review ${entry.review}`, status: "review" };
  return { label: entry.total === 0 ? "No keys yet" : "All approved" };
}

function LanguageCard({ entry, tone, slug }: { entry: Coverage; tone: number; slug: string }) {
  const next = nextStep(entry);
  return (
    <li
      className="coverage-card"
      data-tone={tone}
      style={{ "--percent": entry.percent / 100 } as CSSProperties}
    >
      <span className="coverage-level" aria-hidden="true">
        <svg viewBox="0 0 200 16" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 8C25 0 45 0 70 6s45 8 70 2 40-8 60 0V16H0Z" />
        </svg>
      </span>
      <LanguageBadge lang={entry.lang} tone={tone} />
      <p className="coverage-percent">
        {entry.percent}
        <small>%</small>
      </p>
      <h3 lang={entry.lang}>{languageName(entry.lang)}</h3>
      <p className="coverage-counts">
        {entry.approved} approved · {entry.review} to review · {entry.missing} missing
      </p>
      <Link
        to="/p/$slug/strings"
        params={{ slug }}
        search={{ langs: entry.lang, ...(next.status ? { status: next.status } : {}) }}
        className="coverage-next"
      >
        {next.label}
      </Link>
    </li>
  );
}

function ProjectOverview() {
  const coverage = Route.useLoaderData();
  const { project } = projectRoute.useLoaderData();
  const keys = coverage[0]?.total ?? 0;

  return (
    <section aria-labelledby="coverage-heading">
      <h2 id="coverage-heading" className="section-title">
        Coverage
      </h2>
      {project.languages.length === 0 ? (
        <p className="card muted">
          This project has no target language yet. Add one in Settings to start translating.
        </p>
      ) : (
        <>
          <p className="page-lead">
            {keys === 0
              ? "This project has no keys yet."
              : `${keys} ${keys === 1 ? "key" : "keys"} in ${languageName(project.sourceLang)}.`}
          </p>
          <ul className="coverage-cards">
            {coverage.map((entry) => (
              <LanguageCard
                key={entry.lang}
                entry={entry}
                tone={languageTone(project.languages, entry.lang)}
                slug={project.slug}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
