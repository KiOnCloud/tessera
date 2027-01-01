import type { ApiMemoryImport } from "@tessera/core/api";

type Reason = keyof ApiMemoryImport["skipped"];

const REASONS: Record<Reason, string> = {
  "other-language": "in a language this project does not have",
  "no-source": "without a text in the source language",
  "no-language": "without a language",
  empty: "empty",
  "repeated-language": "a second text in the same language",
  "lost-placeholder": "missing the content of a placeholder",
  "too-long": "too long",
};

export function describeMemoryImport(name: string, { saved, skipped }: ApiMemoryImport): string {
  const kept = `${saved.toLocaleString("en")} ${saved === 1 ? "translation" : "translations"} imported from ${name}.`;
  const left = (Object.keys(REASONS) as Reason[]).flatMap((reason) => {
    const count = skipped[reason] ?? 0;
    return count === 0 ? [] : [`${count.toLocaleString("en")} ${REASONS[reason]}`];
  });
  return left.length === 0 ? kept : `${kept} Left out: ${left.join(", ")}.`;
}
