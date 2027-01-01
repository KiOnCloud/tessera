import { jsonSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/json-schema";
import { type GlossaryTerm, type Mistake, syntaxForFormat } from "@tessera/core/qa/index";
import {
  type Claim,
  mistakesIn,
  type Passage,
  passagesOf,
  termsToKeep,
} from "@tessera/core/qa/reading";
import type { Db } from "../platform";
import type { AiSettings } from "../platform/settings";
import { Refusal } from "../refusal";
import { readAllowance } from "../repo/ai-usage";
import { listGlossary } from "../repo/glossary";
import type { Project } from "../repo/projects";
import { countUnread, listUnread, saveReadings, type UnreadText } from "../repo/readings";
import {
  askClaude,
  type ClaudeSettings,
  explain,
  isUnreadableAnswer,
  openClaude,
  type TokenUsage,
} from "./claude";
import { buildProofreadDocument, type NumberedPassage, PROOFREAD_PROMPT } from "./proofread-prompt";
import { creditsRefused, limitReached, spendOnAi } from "./spending";
import { usageMonth } from "./usage";

const TEXTS_PER_PART = 36;
const REQUESTS_AT_ONCE = 3;
const PASSAGES_PER_REQUEST = 16;
const CHARACTERS_PER_REQUEST = 4000;

const answerFormat = jsonSchemaOutputFormat({
  type: "object",
  properties: {
    mistakes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          n: { type: "integer" },
          wrong: { type: "string" },
          right: { type: "string" },
          kind: { type: "string", enum: ["spelling", "grammar"] },
          why: { type: "string" },
        },
        required: ["n", "wrong", "right", "kind", "why"],
        additionalProperties: false,
      },
    },
  },
  required: ["mistakes"],
  additionalProperties: false,
} as const);

export type Proofreading = {
  db: Db;
  ai: AiSettings;
  fetch?: typeof fetch | undefined;
  signal?: AbortSignal | undefined;
};

export type ProofreadPart = { read: number; mistakes: number; notRead: number; left: number };

type Page = UnreadText & { passages: Passage[] };
type Found = UnreadText & { mistakes: Mistake[] };

const lengthOf = ({ source, passages }: Page) =>
  passages.reduce((sum, { text }) => sum + text.length + source.length, 0);

export function packPages(pages: readonly Page[]): Page[][] {
  const requests: Page[][] = [];
  let passages = 0;
  let characters = 0;
  for (const page of pages) {
    const open = requests.at(-1);
    const fits =
      open?.[0]?.lang === page.lang &&
      passages + page.passages.length <= PASSAGES_PER_REQUEST &&
      characters + lengthOf(page) <= CHARACTERS_PER_REQUEST;
    if (open !== undefined && fits) {
      open.push(page);
      passages += page.passages.length;
      characters += lengthOf(page);
    } else {
      requests.push([page]);
      passages = page.passages.length;
      characters = lengthOf(page);
    }
  }
  return requests;
}

async function askAbout(
  settings: ClaudeSettings,
  lang: string,
  pages: readonly Page[],
  glossary: readonly GlossaryTerm[],
): Promise<{
  claims: (Claim & { n: number })[] | null;
  numbered: NumberedPassage[];
  usage: TokenUsage;
}> {
  const numbered = pages
    .flatMap(({ passages, source }) => passages.map((passage) => ({ passage, source })))
    .map((entry, index) => ({ ...entry, n: index + 1 }));
  const keep = termsToKeep(
    pages.map(({ text }) => text),
    { glossary, lang },
  );
  const spent: TokenUsage = { inputTokens: 0, outputTokens: 0 };
  try {
    const { answer, stopReason, usage } = await askClaude(openClaude(settings), settings, {
      system: PROOFREAD_PROMPT,
      document: buildProofreadDocument(lang, numbered, keep),
      format: answerFormat,
    });
    if (answer === null || stopReason !== "end_turn") return { claims: null, numbered, usage };
    return { claims: [...answer.mistakes], numbered, usage };
  } catch (error) {
    const failure = explain(error, spent);
    if (failure !== null) throw failure;
    if (!isUnreadableAnswer(error)) throw error;
    return { claims: null, numbered, usage: spent };
  }
}

async function readPages(
  { db, ai, fetch, signal }: Proofreading,
  target: Project,
  pages: readonly Page[],
  glossary: readonly GlossaryTerm[],
  now: Date,
): Promise<{ found: Found[]; notRead: number }> {
  const [first] = pages;
  if (first === undefined) return { found: [], notRead: 0 };
  const { claims, numbered } = await spendOnAi(
    { db, ai },
    target.workspaceId,
    { tiles: pages.length, now },
    () =>
      askAbout(
        { apiKey: ai.apiKey ?? "", baseUrl: ai.baseUrl, model: ai.model, fetch, signal },
        first.lang,
        pages,
        glossary,
      ),
  );
  if (claims === null) return { found: [], notRead: pages.length };
  const numberOf = new Map(numbered.map(({ n, passage }) => [passage, n]));
  return {
    notRead: 0,
    found: pages.map(({ passages, ...text }) => ({
      ...text,
      mistakes: mistakesIn(
        passages.map((passage) => ({
          passage,
          claims: claims.filter(({ n }) => n === numberOf.get(passage)),
        })),
        { lang: text.lang, source: text.source, glossary },
      ),
    })),
  };
}

async function readOrSplit(
  ...[proofreading, target, pages, glossary, now]: Parameters<typeof readPages>
): Promise<{ found: Found[]; notRead: number }> {
  const whole = await readPages(proofreading, target, pages, glossary, now);
  if (whole.notRead === 0 || pages.length === 1) return whole;
  const found: Found[] = [];
  let notRead = 0;
  for (const page of pages) {
    const alone = await readPages(proofreading, target, [page], glossary, now);
    found.push(...alone.found);
    notRead += alone.notRead;
  }
  return { found, notRead };
}

export async function proofreadPart(
  proofreading: Proofreading,
  target: Project,
  { languages, skip }: { languages: readonly string[]; skip: number },
  now: Date,
): Promise<ProofreadPart> {
  const { db, ai } = proofreading;
  if (ai.apiKey === undefined) throw new Refusal(503, "ai.proofreadNotSetUp");
  const unread = await listUnread(db, target, languages, { limit: TEXTS_PER_PART, skip });
  if (unread.length === 0) return { read: 0, mistakes: 0, notRead: 0, left: 0 };
  const syntax = syntaxForFormat(target.fileFormat);
  const pages = unread.map((text) => ({
    ...text,
    passages: passagesOf(text.text, text.lang, syntax),
  }));
  const wordless = pages.filter(({ passages }) => passages.length === 0);
  const [{ usage, left }, glossary] = await Promise.all([
    readAllowance(db, target.workspaceId, usageMonth(now), ai.monthlyTileLimit, now),
    listGlossary(db, target),
  ]);
  const allowed = left ?? pages.length;
  const readable = pages.filter(({ passages }) => passages.length > 0);
  if (readable.length > 0 && allowed <= 0) {
    const isMonthFull = ai.monthlyTileLimit !== null && usage.tiles >= ai.monthlyTileLimit;
    throw isMonthFull ? limitReached(ai) : creditsRefused();
  }
  const requests = packPages(readable.slice(0, allowed)).slice(0, REQUESTS_AT_ONCE);
  const results = await Promise.allSettled(
    requests.map((request) => readOrSplit(proofreading, target, request, glossary, now)),
  );
  const answers = results.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
  );
  const failed = results.find((result) => result.status === "rejected");
  if (failed !== undefined && answers.length === 0) throw failed.reason;

  const found = [
    ...wordless.map(({ passages: _, ...text }) => ({ ...text, mistakes: [] })),
    ...answers.flatMap((answer) => answer.found),
  ];
  await saveReadings(db, found, now);
  const notRead = answers.reduce((sum, answer) => sum + answer.notRead, 0);
  return {
    read: found.length,
    mistakes: found.reduce((sum, { mistakes }) => sum + mistakes.length, 0),
    notRead,
    left: Math.max(0, (await countUnread(db, target, languages)) - skip - notRead),
  };
}
