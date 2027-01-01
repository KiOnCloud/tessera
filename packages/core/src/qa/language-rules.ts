const languages = (list: string): ReadonlySet<string> => new Set(list.split(" "));

export const baseLanguage = (tag: string) => (tag.split(/[-_]/, 1)[0] ?? "").toLowerCase();

const isIn = (list: ReadonlySet<string>) => (tag: string) => list.has(baseLanguage(tag));

export const writesWithoutSpaces = isIn(languages("zh yue wuu ja th lo km my bo dz"));
export const isRightToLeft = isIn(languages("ar he iw fa ur ps ckb ug sd yi dv"));
export const capitalizesNouns = isIn(languages("de lb"));
export const omitsSentenceMarks = isIn(languages("th lo km my bo dz"));
export const endsVerbsWithFullStop = isIn(languages("ja ko hi bn mr ne"));
export const usesTypographicSpaces = isIn(
  languages("fr br cs sk pl ru uk be bg sr hr sl lt lv et fi hu"),
);
const usesFullWidthMarks = isIn(languages("zh yue wuu ja"));
const usesArabicMarks = isIn(languages("ar fa ur ps ckb ug sd"));
const usesDanda = isIn(languages("hi bn as ne sa mai or pa"));

export type SentenceMark = "." | "?" | "!" | ":" | ";" | "," | "…";

const signsOfMark: Readonly<Record<SentenceMark, string>> = {
  ".": ".。．｡।॥۔։።။។៕།",
  "?": "?？؟\u037E՞፧",
  "!": "!！՜",
  ":": ":：",
  ";": ";；؛",
  ",": ",，、､،",
  "…": "…⋯‥",
};

const isSentenceMark = (mark: string): mark is SentenceMark => mark in signsOfMark;
const markOfSign = new Map<string, SentenceMark>(
  Object.entries(signsOfMark).flatMap(([mark, signs]) =>
    isSentenceMark(mark) ? [...signs].map((sign): [string, SentenceMark] => [sign, mark]) : [],
  ),
);

export function sentenceMarkOf(sign: string, lang: string): SentenceMark | null {
  const language = baseLanguage(lang);
  if (language === "el" && sign === ";") return "?";
  if (language === "el" && (sign === "·" || sign === "\u0387")) return ";";
  if (language === "hy" && sign === ":") return ".";
  return markOfSign.get(sign) ?? null;
}

function spaceBeforeFrenchMark(mark: SentenceMark, lang: string): string {
  if (baseLanguage(lang) !== "fr") return "";
  if (mark === ":") return "\u00A0";
  return /[-_](?:CA|CH)\b/i.test(lang) ? "" : "\u202F";
}

const fullStops: Readonly<Record<string, string>> = { ur: "۔", hy: "։", am: "።", ti: "።" };
const greekSigns: Readonly<Partial<Record<SentenceMark, string>>> = { "?": ";", ";": "·" };
const arabicSigns: Readonly<Partial<Record<SentenceMark, string>>> = {
  "?": "؟",
  ";": "؛",
  ",": "،",
};
const fullWidthSigns: Readonly<Partial<Record<SentenceMark, string>>> = {
  ".": "。",
  "?": "？",
  "!": "！",
  ":": "：",
  ";": "；",
  ",": "，",
};

export function writtenMark(mark: SentenceMark, lang: string): string | null {
  const language = baseLanguage(lang);
  if (mark === "…") return mark;
  if (omitsSentenceMarks(lang) && (mark === "." || mark === "?")) return null;
  if (language === "hy" && mark !== "." && mark !== ",") return null;
  if (usesFullWidthMarks(lang)) {
    return language === "ja" && mark === "," ? "、" : (fullWidthSigns[mark] ?? mark);
  }
  if (usesArabicMarks(lang) && mark !== ".") return arabicSigns[mark] ?? mark;
  if (language === "el") return greekSigns[mark] ?? mark;
  if (mark === ".") return usesDanda(lang) ? "।" : (fullStops[language] ?? mark);
  return mark === "," ? mark : spaceBeforeFrenchMark(mark, lang) + mark;
}

export function isForeignMark(sign: string, before: string, lang: string): boolean {
  if (sign === "?") {
    if (baseLanguage(lang) === "el") return /[\p{Script=Greek}\s]/u.test(before);
    return usesArabicMarks(lang) && /[\p{Script=Arabic}\s]/u.test(before);
  }
  return (
    sign === "." &&
    usesFullWidthMarks(lang) &&
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(before)
  );
}

const wordsThatMayRepeat: Readonly<Record<string, ReadonlySet<string>>> = {
  cs: languages("se"),
  da: languages("det der de at den i på til"),
  de: languages("die der das sie den dem ihr wir ihnen sich ist"),
  en: languages("that had is her you bye ha no very knock blah so do in on out"),
  es: languages("nos muy poco casi"),
  fr: languages("vous nous elle elles que"),
  it: languages("piano mano via quasi poco così sotto"),
  nb: languages("det de den at i på til som er"),
  nl: languages("dat je die ze het we er u in"),
  nn: languages("det dei den at i på til som er"),
  no: languages("det de den at i på til som er"),
  pl: languages("bardzo tak nie po raz"),
  pt: languages("nos quase muito logo se"),
  ro: languages("foarte încet"),
  ru: languages("очень чуть еле да нет"),
  sk: languages("sa"),
  sv: languages("det de den att i på till är som"),
  uk: languages("дуже ледь так ні"),
};

const vietnameseWordsThatNeverRepeat = languages(
  "và của các những là được với trong bạn này đã sẽ khi hoặc nếu một trên bởi rằng thì mà nhưng vì",
);

export function repeatsByMistake(word: string, lang: string): boolean {
  const language = baseLanguage(lang);
  const lowered = word.toLowerCase();
  if (language === "vi") return vietnameseWordsThatNeverRepeat.has(lowered.normalize("NFC"));
  const allowed = Object.hasOwn(wordsThatMayRepeat, language)
    ? wordsThatMayRepeat[language]
    : undefined;
  return allowed !== undefined && !allowed.has(lowered);
}
