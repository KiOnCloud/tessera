export const GLOSSARY_KINDS = ["keep", "translate"] as const;
export type GlossaryKind = (typeof GLOSSARY_KINDS)[number];

export type GlossaryTerm = {
  term: string;
  kind: GlossaryKind;
  caseSensitive: boolean;
  translations: Readonly<Record<string, string>>;
};

export type TermRange = { start: number; end: number };

export type GlossaryFinding = {
  term: string;
  ok: boolean;
  message: string;
};

const unspacedScripts =
  "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Khmer}\\p{Script=Myanmar}";
const spacedWordCharacter = `(?:(?![${unspacedScripts}])[\\p{L}\\p{N}\\p{M}])`;
const unspaced = new RegExp(`[${unspacedScripts}]`, "u");

const escapeForPattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function patternFor(term: string, caseSensitive: boolean): RegExp | null {
  const characters = [...term];
  const first = characters[0];
  const last = characters.at(-1);
  if (first === undefined || last === undefined) return null;
  const lead = unspaced.test(first) ? "" : `(?<!${spacedWordCharacter})`;
  const tail = unspaced.test(last) ? "" : `(?!${spacedWordCharacter})`;
  return new RegExp(`${lead}${escapeForPattern(term)}${tail}`, caseSensitive ? "gu" : "giu");
}

export function findTerm(text: string, term: string, caseSensitive: boolean): TermRange[] {
  const pattern = patternFor(term.trim(), caseSensitive);
  if (pattern === null) return [];
  return [...text.matchAll(pattern)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
  }));
}

const composed = (text: string) => text.normalize("NFC");

const contains = (text: string, term: string, caseSensitive: boolean) =>
  findTerm(composed(text), composed(term), caseSensitive).length > 0;

export type TermRule = {
  term: string;
  kind: GlossaryKind;
  caseSensitive: boolean;
  expected: string;
};

export function termRulesFor(
  source: string,
  lang: string,
  glossary: readonly GlossaryTerm[],
): TermRule[] {
  return glossary.flatMap(({ term, kind, caseSensitive, translations }): TermRule[] => {
    if (!contains(source, term, caseSensitive)) return [];
    if (kind === "keep") return [{ term, kind, caseSensitive, expected: term }];
    const fixed = translations[lang]?.trim();
    if (fixed === undefined || fixed === "") return [];
    return [{ term, kind, caseSensitive, expected: fixed }];
  });
}

export function checkGlossary(
  source: string,
  target: string,
  lang: string,
  glossary: readonly GlossaryTerm[],
): GlossaryFinding[] {
  return termRulesFor(source, lang, glossary).map(({ term, kind, caseSensitive, expected }) => {
    const ok = contains(target, expected, caseSensitive);
    if (kind === "keep") {
      return {
        term,
        ok,
        message: ok
          ? `"${term}" is kept as it is.`
          : `Keep "${term}" as it is; do not translate it.`,
      };
    }
    return {
      term,
      ok,
      message: ok
        ? `"${term}" is translated as "${expected}".`
        : `Translate "${term}" as "${expected}".`,
    };
  });
}
