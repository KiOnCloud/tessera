import type { Entry } from "@tessera/core/formats/types";
import { looksBranching, parseIcu } from "@tessera/core/qa/icu";

export function sourceWarnings(entries: readonly Entry[]): string[] {
  return entries.flatMap((entry) => {
    if (entry.text.trim() === "") return [`${entry.name}: the source text is empty.`];
    if (!looksBranching(entry.text)) return [];
    const parsed = parseIcu(entry.text);
    return parsed.ok
      ? []
      : [`${entry.name}: ${parsed.error} Translations of it cannot be checked until it is fixed.`];
  });
}
