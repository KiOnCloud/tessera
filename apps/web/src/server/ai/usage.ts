import { companiesOf } from "../ai-vendors";
import type { AiSettings } from "../platform/settings";
import type { ModelTokens, UsageCount } from "../repo/ai-usage";

export type AiStatus = UsageCount & {
  available: boolean;
  model: string;
  month: string;
  limit: number | null;
  limitReached: boolean;
  models: readonly ModelTokens[];
  secondLook: { companies: string[]; models: string[]; allowed: boolean } | null;
};

export const FILL_RUN_LIMIT = 500;

export function usageMonth(now: Date): string {
  return now.toISOString().slice(0, 7);
}

export function describeUsage(
  settings: Pick<AiSettings, "apiKey" | "model" | "monthlyTileLimit" | "secondReaders">,
  month: string,
  used: UsageCount,
  { models, allowed }: { models: readonly ModelTokens[]; allowed: boolean },
): AiStatus {
  const limit = settings.monthlyTileLimit;
  return {
    ...used,
    available: settings.apiKey !== undefined,
    model: settings.model,
    month,
    limit,
    limitReached: limit !== null && used.tiles >= limit,
    models,
    secondLook:
      settings.secondReaders.length === 0
        ? null
        : {
            companies: companiesOf(settings.secondReaders),
            models: settings.secondReaders.map(({ model }) => model),
            allowed,
          },
  };
}
