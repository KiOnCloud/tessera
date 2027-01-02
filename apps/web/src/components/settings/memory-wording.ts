import type { ApiMemoryImport } from "@tessera/core/api";
import type { Translate } from "~/i18n/text";

type Reason = keyof ApiMemoryImport["skipped"];

const REASONS: readonly Reason[] = [
  "other-language",
  "no-source",
  "no-language",
  "empty",
  "repeated-language",
  "lost-placeholder",
  "too-long",
];

export function describeMemoryImport(
  t: Translate,
  name: string,
  { saved, skipped }: ApiMemoryImport,
): string {
  const kept = t("memoryImport.saved", { count: saved, name });
  const left = REASONS.flatMap((reason) => {
    const count = skipped[reason] ?? 0;
    return count === 0 ? [] : [t(`memoryImport.${reason}`, { count })];
  });
  return left.length === 0
    ? kept
    : `${kept} ${t("memoryImport.leftOut", { list: left.join(", ") })}`;
}
