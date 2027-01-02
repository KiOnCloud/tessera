import type { CheckFinding } from "@tessera/core/api";
import { nameInProject } from "@tessera/core/namespaces";
import type { Client } from "../client";
import { type Context, UsageError } from "../context";

const FAIL_ON = ["error", "warning", "never"] as const;
export type FailOn = (typeof FAIL_ON)[number];

export function failOnOf(value: string | undefined): FailOn {
  const found = FAIL_ON.find((option) => option === (value ?? "error"));
  if (found === undefined) {
    throw new UsageError(`--fail-on takes error, warning or never. Got "${value}".`);
  }
  return found;
}

const counted = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

const describe = ({ key, namespace, level, message, check }: CheckFinding) =>
  `  ${level === "error" ? "error  " : "warning"}  ${nameInProject({ namespace, name: key })}  ${message} [${check}]`;

export async function check(
  context: Context,
  client: Client,
  options: { lang: string | undefined; failOn: FailOn },
): Promise<number> {
  const byLanguage = new Map<string, CheckFinding[]>();
  let checked = 0;
  let cursor: string | null = null;
  do {
    const page = await client.checks(options.lang, cursor);
    for (const finding of page.findings) {
      byLanguage.set(finding.lang, [...(byLanguage.get(finding.lang) ?? []), finding]);
    }
    checked += page.checked;
    cursor = page.nextCursor;
  } while (cursor !== null);

  for (const [lang, findings] of byLanguage) {
    context.out(lang);
    for (const finding of findings) context.out(describe(finding));
  }
  const all = [...byLanguage.values()].flat();
  const errors = all.filter((finding) => finding.level === "error").length;
  const warnings = all.length - errors;
  context.out(
    `${counted(errors, "error", "errors")} and ${counted(warnings, "warning", "warnings")} in ${counted(checked, "translation", "translations")}.`,
  );
  const fails =
    options.failOn === "never" ? false : options.failOn === "warning" ? all.length > 0 : errors > 0;
  return fails ? 1 : 0;
}
