export const KEPT_DAYS = 90;
const MOST_OUTAGES = 200;
const DAY_SECONDS = 86_400;

export type DayRow = {
  day: string;
  service: string;
  checks: number;
  failed: number;
  checkedAt: number;
};
export type OutageRow = { service: string; startedAt: number; endedAt: number | null };
export type Outcome = { service: string; hasFailed: boolean };

export const minuteOf = (at: number): number => Math.floor(at / 60);
export const dayOf = (at: number): string => new Date(at * 1000).toISOString().slice(0, 10);
export const daysUntil = (at: number): string[] =>
  Array.from({ length: KEPT_DAYS }, (_, index) =>
    dayOf(at - (KEPT_DAYS - 1 - index) * DAY_SECONDS),
  );

const firstDay = (at: number) => dayOf(at - (KEPT_DAYS - 1) * DAY_SECONDS);
const startOf = (day: string) => Date.parse(`${day}T00:00:00Z`) / 1000;

export async function readLastChecks(
  db: D1Database,
  at: number,
): Promise<ReadonlyMap<string, number>> {
  const { results } = await db
    .prepare(
      "SELECT service, max(checked_at) AS checkedAt FROM day WHERE day >= ? GROUP BY service",
    )
    .bind(dayOf(at - DAY_SECONDS))
    .all<{ service: string; checkedAt: number }>();
  return new Map(results.map(({ service, checkedAt }) => [service, checkedAt]));
}

const IS_NEWEST =
  "NOT EXISTS (SELECT 1 FROM day WHERE day >= ?1 AND service = ?2 AND checked_at >= ?3)";

export async function saveOutcomes(
  db: D1Database,
  outcomes: readonly Outcome[],
  at: number,
): Promise<void> {
  const day = dayOf(at);
  const minute = minuteOf(at) * 60;
  const begin = db.prepare(`INSERT INTO outage (service, started_at) SELECT ?2, ?4
    WHERE NOT EXISTS (SELECT 1 FROM outage WHERE service = ?2 AND ended_at IS NULL) AND ${IS_NEWEST}`);
  const end = db.prepare(
    `UPDATE outage SET ended_at = ?4 WHERE service = ?2 AND ended_at IS NULL AND ${IS_NEWEST}`,
  );
  const count = db.prepare(`INSERT INTO day (day, service, checks, failed, checked_at)
    VALUES (?1, ?2, 1, ?5, ?4)
    ON CONFLICT (day, service) DO UPDATE SET checks = checks + 1,
      failed = failed + excluded.failed, checked_at = excluded.checked_at
    WHERE checked_at < ?3`);
  await db.batch(
    outcomes.flatMap(({ service, hasFailed }) => [
      (hasFailed ? begin : end).bind(day, service, minute, at),
      count.bind(day, service, minute, at, hasFailed ? 1 : 0),
    ]),
  );
}

export async function forgetOld(db: D1Database, at: number): Promise<void> {
  const first = firstDay(at);
  await db.batch([
    db.prepare("DELETE FROM day WHERE day < ?").bind(first),
    db.prepare("DELETE FROM outage WHERE ended_at < ?").bind(startOf(first)),
  ]);
}

export async function readRecords(
  db: D1Database,
  at: number,
): Promise<{ days: DayRow[]; outages: OutageRow[] }> {
  const first = firstDay(at);
  const [days, outages] = await Promise.all([
    db
      .prepare(
        "SELECT day, service, checks, failed, checked_at AS checkedAt FROM day WHERE day >= ?",
      )
      .bind(first)
      .all<DayRow>(),
    db
      .prepare(
        `SELECT service, started_at AS startedAt, ended_at AS endedAt FROM outage
          WHERE ended_at IS NULL OR ended_at >= ?
          ORDER BY ended_at IS NULL DESC, started_at DESC LIMIT ?`,
      )
      .bind(startOf(first), MOST_OUTAGES)
      .all<OutageRow>(),
  ]);
  return { days: days.results, outages: outages.results };
}
