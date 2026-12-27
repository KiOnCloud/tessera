import type { Coverage } from "@tessera/core/api";
import type { Client } from "../client";
import { type Context, UsageError } from "../context";

export type StatusOptions = { failUnder?: string };

export function approvedPercent(coverage: Coverage): number {
  return coverage.total === 0 ? 100 : (coverage.approved / coverage.total) * 100;
}

function threshold(value: string | undefined): number | null {
  if (value === undefined) return null;
  const percent = Number(value);
  if (value.trim() === "" || !Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new UsageError(`--fail-under takes a percentage from 0 to 100. Got "${value}".`);
  }
  return percent;
}

export async function status(
  context: Context,
  client: Client,
  options: StatusOptions,
): Promise<number> {
  const required = threshold(options.failUnder);
  const { project, keys, coverage } = await client.status();
  context.out(
    `${project.name} (${project.slug}): ${keys} ${keys === 1 ? "key" : "keys"}, source ${project.sourceLang}`,
  );
  const width = Math.max(0, ...coverage.map((entry) => entry.lang.length));
  for (const entry of coverage) {
    const percent = `${Math.floor(approvedPercent(entry))}%`.padStart(4);
    context.out(
      `  ${entry.lang.padEnd(width)}  ${percent}  ${entry.approved} approved, ${entry.review} in review, ${entry.missing} missing`,
    );
  }
  if (required === null) return 0;
  const behind = coverage.filter((entry) => approvedPercent(entry) < required);
  for (const entry of behind) {
    context.err(
      `${entry.lang} is ${Math.floor(approvedPercent(entry))}% approved, under the required ${required}%.`,
    );
  }
  return behind.length === 0 ? 0 : 1;
}
