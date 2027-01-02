import { checkBrackets } from "./brackets";
import { checkBranchPlaceholders, checkEmptyBranch, checkPlaceholderOrder } from "./branches";
import type { Edit, Finding } from "./finding";
import { shortenDetail } from "./finding";
import type { GlossaryTerm } from "./glossary";
import { checkLinks } from "./links";
import { checkTags } from "./markup";
import { checkNumbers } from "./numbers";
import type { PlaceholderSyntax } from "./placeholders";
import { checkPluralForms } from "./plural-forms";
import { checkEndMark, checkOpeningMark } from "./punctuation";
import { checkSigns } from "./signs";
import { checkLineBreaks, checkSpaces } from "./spaces";
import { editInMessage, pairBranches, readMessage, type TextPair } from "./visible-text";
import {
  checkAllCapitals,
  checkFirstLetter,
  checkMuchLonger,
  checkRepeatedWords,
  checkUntranslated,
} from "./words";

export type PairInput = {
  source: string;
  target: string;
  lang: string;
  sourceLang: string;
  glossary: readonly GlossaryTerm[];
  syntax: PlaceholderSyntax;
};

const checksOfText: readonly ((pair: TextPair) => Finding[])[] = [
  checkTags,
  checkPlaceholderOrder,
  checkNumbers,
  checkEndMark,
  checkOpeningMark,
  checkBrackets,
  checkSigns,
  checkLinks,
  checkSpaces,
  checkLineBreaks,
  checkFirstLetter,
  checkAllCapitals,
  checkRepeatedWords,
  checkMuchLonger,
];

function editsInMessage(pair: TextPair, edits: readonly Edit[] | undefined): Edit[] | undefined {
  const moved = edits?.map((edit) => editInMessage(pair.target, edit));
  return moved?.every((edit) => edit !== null) ? moved : undefined;
}

type FoundInBranch = { finding: Finding; branch: string | null };

function checkBranch(pair: TextPair): FoundInBranch[] {
  const { source, target } = pair;
  if (target.text.trim() === "") {
    return checkEmptyBranch(pair).map((finding) => ({ finding, branch: null }));
  }
  if (source.text.trim() === "") return [];
  return checksOfText.flatMap((check) =>
    check(pair).map((finding) => ({
      finding: { ...finding, edits: editsInMessage(pair, finding.edits) },
      branch: target.branch?.name ?? null,
    })),
  );
}

function mergeRepeated(found: readonly FoundInBranch[], branchCount: number): Finding[] {
  const groups = new Map<string, FoundInBranch[]>();
  for (const entry of found) {
    const name = `${entry.finding.check} ${shortenDetail(entry.finding.detail)}`;
    const group = groups.get(name);
    if (group === undefined) groups.set(name, [entry]);
    else group.push(entry);
  }
  return [...groups.values()].flatMap((group): Finding[] => {
    const [first] = group;
    if (first === undefined) return [];
    const branches = new Set(group.flatMap(({ branch }) => branch ?? []));
    const isEverywhere = branches.size === 0 || group.length >= branchCount;
    const where = isEverywhere ? "" : ` in the branch ${[...branches].join(", ")}`;
    const edits = group.flatMap(({ finding }) => finding.edits ?? []);
    const isRepairable = group.every(({ finding }) => finding.edits !== undefined);
    return [
      {
        check: first.finding.check,
        detail: shortenDetail(first.finding.detail),
        problem: `${first.finding.problem}${where}`,
        edits: isRepairable && edits.length > 0 ? edits : undefined,
      },
    ];
  });
}

const inMessage = (finding: Finding): FoundInBranch => ({ finding, branch: null });

export function compareTexts(input: PairInput): Finding[] {
  const { source, target, lang, sourceLang, glossary, syntax } = input;
  if (source.trim() === "" || target.trim() === "") return [];
  const sourceMessage = readMessage(source, sourceLang, syntax);
  const targetMessage = readMessage(target, lang, syntax);
  if (sourceMessage === null || targetMessage === null) return [];

  const pairs = pairBranches(sourceMessage, targetMessage, glossary);
  const plurals = checkPluralForms(
    target,
    targetMessage.elements ?? [],
    sourceMessage.elements ?? [],
    lang,
    syntax,
  );
  return mergeRepeated(
    [
      ...plurals.map(inMessage),
      ...(source === target ? [] : checkBranchPlaceholders(pairs).map(inMessage)),
      ...pairs.flatMap(checkBranch),
      ...checkUntranslated(source, target, pairs).map(inMessage),
    ],
    pairs.length,
  );
}
