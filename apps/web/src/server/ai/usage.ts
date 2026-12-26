import type { AiSettings } from "../platform/settings";
import type { UsageCount } from "../repo/ai-usage";

export type AiStatus = UsageCount & {
  available: boolean;
  model: string;
  month: string;
  limit: number | null;
  limitReached: boolean;
};

export const FILL_RUN_LIMIT = 500;

export function usageMonth(now: Date): string {
  return now.toISOString().slice(0, 7);
}

export function describeUsage(
  settings: Pick<AiSettings, "apiKey" | "model" | "monthlyTileLimit">,
  month: string,
  used: UsageCount,
): AiStatus {
  const limit = settings.monthlyTileLimit;
  return {
    ...used,
    available: settings.apiKey !== undefined,
    model: settings.model,
    month,
    limit,
    limitReached: limit !== null && used.tiles >= limit,
  };
}

export function limitMessage(limit: number): string {
  return `This workspace has used all ${limit} AI drafts for this month. The count starts again on the 1st.`;
}
