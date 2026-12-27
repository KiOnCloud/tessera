import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import { getCoverageFn } from "~/server/functions/projects";

const projectRoute = getRouteApi("/_app/p/$slug");

export const Route = createFileRoute("/_app/p/$slug/overview")({
  loader: ({ params }) => getCoverageFn({ data: { slug: params.slug } }),
  component: ProjectOverview,
});

function ProjectOverview() {
  const coverage = Route.useLoaderData();
  const { project } = projectRoute.useLoaderData();
  const keys = coverage[0]?.total ?? 0;

  return (
    <section className="card" aria-labelledby="coverage-heading">
      <h2 id="coverage-heading">Coverage</h2>
      {project.languages.length === 0 ? (
        <p className="muted">
          This project has no target language yet. Add one in Settings to start translating.
        </p>
      ) : (
        <>
          <p className="muted">
            {keys === 0
              ? "This project has no keys yet."
              : `${keys} ${keys === 1 ? "key" : "keys"} in ${project.sourceLang}.`}
          </p>
          <table className="rows rows-stack">
            <thead>
              <tr>
                <th scope="col">Language</th>
                <th scope="col">Approved</th>
                <th scope="col">To review</th>
                <th scope="col">Missing</th>
                <th scope="col">Coverage</th>
              </tr>
            </thead>
            <tbody>
              {coverage.map((entry) => (
                <tr key={entry.lang}>
                  <th scope="row">
                    <code>{entry.lang}</code>
                  </th>
                  <td data-label="Approved">{entry.approved}</td>
                  <td data-label="To review">{entry.review}</td>
                  <td data-label="Missing">{entry.missing}</td>
                  <td data-label="Coverage">
                    <span>
                      <progress
                        className="coverage"
                        max={100}
                        value={entry.percent}
                        aria-label={`${entry.lang} coverage`}
                      />{" "}
                      {entry.percent}%
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
