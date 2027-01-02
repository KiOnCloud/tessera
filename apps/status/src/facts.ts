import type { ServiceId } from "./checks";
import { type DayRow, daysUntil, type OutageRow } from "./store";

const LATE_AFTER_SECONDS = 5 * 60;

export type Day = { day: string; checks: number; failed: number };
export type ServiceFacts = {
  id: ServiceId;
  isUp: boolean | null;
  uptime: number | null;
  days: Day[];
};
export type Outage = { service: ServiceId; startedAt: number; endedAt: number | null };
export type Facts = {
  state: "good" | "down" | "late" | "new";
  checkedAt: number | null;
  services: ServiceFacts[];
  outages: Outage[];
};

export const shareOfGood = (checks: number, failed: number): number | null =>
  checks === 0 ? null : Math.floor(((checks - failed) * 10_000) / checks) / 100;

export function factsOf(
  { days, outages }: { days: readonly DayRow[]; outages: readonly OutageRow[] },
  now: number,
  watched: readonly ServiceId[],
): Facts {
  const known = outages.flatMap(({ service, ...times }) => {
    const id = watched.find((one) => one === service);
    return id === undefined ? [] : [{ service: id, ...times }];
  });
  const down = new Set(
    known.filter(({ endedAt }) => endedAt === null).map(({ service }) => service),
  );
  const services = watched.map((id): ServiceFacts => {
    const mine = new Map(
      days.filter(({ service }) => service === id).map((row) => [row.day, row] as const),
    );
    const each = daysUntil(now).map((day): Day => {
      const { checks = 0, failed = 0 } = mine.get(day) ?? {};
      return { day, checks, failed };
    });
    const sum = (field: "checks" | "failed") => each.reduce((total, day) => total + day[field], 0);
    const uptime = shareOfGood(sum("checks"), sum("failed"));
    return { id, isUp: uptime === null ? null : !down.has(id), uptime, days: each };
  });
  const checkedAt = days.length === 0 ? null : Math.max(...days.map((row) => row.checkedAt));
  const stateNow = () => {
    if (checkedAt === null) return "new";
    if (now - checkedAt > LATE_AFTER_SECONDS) return "late";
    return down.size > 0 ? "down" : "good";
  };
  return { state: stateNow(), checkedAt, services, outages: known };
}

const isoOf = (at: number | null) =>
  at === null ? null : new Date(at * 1000).toISOString().replace(".000Z", "Z");

export function jsonOf(facts: Facts | null): object {
  if (facts === null) return { status: "unknown", checkedAt: null, services: [], outages: [] };
  return {
    status: facts.state,
    checkedAt: isoOf(facts.checkedAt),
    services: facts.services,
    outages: facts.outages.map(({ service, startedAt, endedAt }) => ({
      service,
      startedAt: isoOf(startedAt),
      endedAt: isoOf(endedAt),
    })),
  };
}
