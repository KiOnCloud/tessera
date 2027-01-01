import type { AiVendor, SecondReader } from "../ai-vendors";
import type { ModelTokens } from "../repo/ai-usage";
import { judge } from "./judge";
import { buildSecondLookDocument, type DraftRequest, SECOND_LOOK_PROMPT } from "./prompt";
import { askAnthropic } from "./vendors/anthropic";
import { type AskVendor, VendorFailure } from "./vendors/contract";
import { askGoogle } from "./vendors/google";
import { askOpenAi } from "./vendors/openai";

const ASK: Record<AiVendor, AskVendor> = {
  anthropic: askAnthropic,
  openai: askOpenAi,
  google: askGoogle,
};

const PATIENCE_MS = 45_000;

export type SecondLook = { text: string; model: string } | null;

export async function lookAgain(
  {
    readers,
    fetch,
    signal,
  }: {
    readers: readonly SecondReader[];
    fetch?: typeof globalThis.fetch | undefined;
    signal?: AbortSignal | undefined;
  },
  request: DraftRequest,
  draft: string,
): Promise<{ last: SecondLook; spent: ModelTokens[] }> {
  const question = {
    system: SECOND_LOOK_PROMPT,
    document: buildSecondLookDocument(request, draft),
  };
  const spent: ModelTokens[] = [];
  for (const { vendor, model, apiKey, baseUrl } of readers) {
    const patience = AbortSignal.timeout(PATIENCE_MS);
    const access = {
      model,
      apiKey,
      baseUrl,
      fetch,
      signal: signal === undefined ? patience : AbortSignal.any([signal, patience]),
    };
    try {
      const { text, usage } = await ASK[vendor](access, question);
      spent.push({ vendor, model, ...usage });
      if (text === null) continue;
      const { blocking, tooLong } = judge(request, text);
      const isWorse =
        blocking.length > 0 || (tooLong.length > 0 && judge(request, draft).tooLong.length === 0);
      return { last: isWorse ? null : { text, model }, spent };
    } catch (error) {
      if (!(error instanceof VendorFailure)) throw error;
      console.error("second look failed", vendor, error.message);
    }
  }
  return { last: null, spent };
}
