import type { Db } from "../platform";
import type { AiSettings } from "../platform/settings";
import { Refusal } from "../refusal";
import { recordTokens, releaseTiles, reserveTiles } from "../repo/ai-usage";
import { ClaudeFailure, type TokenUsage } from "./claude";
import { usageMonth } from "./usage";

export const limitReached = (ai: AiSettings) =>
  new Refusal(429, "ai.monthlyLimit", { limit: ai.monthlyTileLimit ?? 0 });

export const isNotAccepted = ({ shown }: Refusal): boolean =>
  "key" in shown && shown.key === "ai.notAccepted";

export async function spendOnAi<Answer extends { usage: TokenUsage }>(
  { db, ai }: { db: Db; ai: AiSettings },
  workspaceId: string,
  { tiles, now }: { tiles: number; now: Date },
  ask: () => Promise<Answer>,
): Promise<Answer> {
  const month = usageMonth(now);
  if (!(await reserveTiles(db, workspaceId, month, { tiles, limit: ai.monthlyTileLimit }))) {
    throw limitReached(ai);
  }
  let answer: Answer;
  try {
    answer = await ask();
  } catch (error) {
    await releaseTiles(db, workspaceId, month, tiles);
    if (!(error instanceof ClaudeFailure)) throw error;
    await recordTokens(db, workspaceId, month, error.usage);
    console.error("claude request failed", error.kind);
    throw new Refusal(503, error.shown.key, error.shown.values);
  }
  await recordTokens(db, workspaceId, month, answer.usage);
  return answer;
}
