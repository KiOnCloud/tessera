import type { Edit, Finding } from "./finding";
import { isRightToLeft } from "./language-rules";
import type { TextPair } from "./visible-text";

type Sign = { id: string; text: string; start: number; end: number };

const signPattern =
  /[%٪﹪％\p{Sc}©®™°℃℉§•*＊+＋=＝|｜±×÷≤≥≠≈∞@＠←-⇿➔-➾]|\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*/gu;
const edgeSign = /^[©®™•*←-⇿➔-➾\p{Extended_Pictographic}\p{Regional_Indicator}]/u;
const currencySign = /^\p{Sc}$/u;

const signsWithTwoForms: Readonly<Record<string, string>> = {
  "٪": "%",
  "﹪": "%",
  "％": "%",
  "＊": "*",
  "＋": "+",
  "＝": "=",
  "｜": "|",
  "＠": "@",
  "￥": "¥",
  "＄": "$",
  "￡": "£",
  "￦": "₩",
  "℃": "°",
  "℉": "°",
};

const waysToWriteSign: Readonly<Record<string, RegExp>> = {
  "%": /percent|prozent|pour cent|por ciento|por cento|per cento|procent|процент|відсот|phần trăm|パーセント|百分|퍼센트|بالمئة|بالمائة|في المئة|في المائة|เปอร์เซ็นต์|ร้อยละ|yüzde|persen|प्रतिशत/iu,
  $: /\$|USD|dol+ar|долл?ар|долар|دولار|דולר|ドル|美元|美金|달러|đô|ดอลลาร์/iu,
  "€": /€|EUR|евро|євро|يورو|אירו|ユーロ|欧元|歐元|유로|ยูโร/iu,
  "£": /£|GBP|pound|фунт|ポンド|英镑|英鎊|파운드|ปอนด์/iu,
  "¥": /[¥￥円元]|JPY|CNY|엔|위안|yên|เยน/iu,
  "₫": /₫|(?<!\p{L})đ(?:ồng)?(?!\p{L})|VN[DĐ]/iu,
  "₹": /₹|INR|(?<!\p{L})rs\b|रुप/iu,
  "₩": /₩|KRW|원/iu,
  "₽": /₽|RUB|руб/iu,
  "฿": /฿|THB|บาท/iu,
  "×": /(?:\p{Nd}|\s)[xXх*](?:\p{Nd}|\s)/u,
  "•": /[·・●◦‣▪-]/u,
};

const mirroredArrows: Readonly<Record<string, string>> = {
  "←": "→",
  "→": "←",
  "⇐": "⇒",
  "⇒": "⇐",
  "⬅": "➡",
  "➡": "⬅",
  "👈": "👉",
  "👉": "👈",
};

const lookUp = <Value>(table: Readonly<Record<string, Value>>, sign: string): Value | undefined =>
  Object.hasOwn(table, sign) ? table[sign] : undefined;

const findSigns = (plain: string): Sign[] =>
  [...plain.matchAll(signPattern)].map((match) => {
    const text = match[0];
    return {
      id: lookUp(signsWithTwoForms, text) ?? text.replaceAll("\uFE0F", ""),
      text,
      start: match.index,
      end: match.index + text.length,
    };
  });

const firstOfEach = (signs: readonly Sign[]): Map<string, Sign> => {
  const first = new Map<string, Sign>();
  for (const sign of signs) if (!first.has(sign.id)) first.set(sign.id, sign);
  return first;
};

function repeatAtEdge(source: string, target: string, { start, end }: Sign): Edit[] | undefined {
  if (target !== target.trim()) return undefined;
  if (start === 0) {
    const lead = source.slice(0, source.length - source.slice(end).trimStart().length);
    return lead.length === source.length ? undefined : [{ start: 0, end: 0, text: lead }];
  }
  if (end !== source.length) return undefined;
  const tail = source.slice(source.slice(0, start).trimEnd().length);
  return tail.length === source.length
    ? undefined
    : [{ start: target.length, end: target.length, text: tail }];
}

function checkDoubledPercent({ source, target, syntax }: TextPair): Finding[] {
  const isPrintf = source.tokens.some(
    ({ kind, text }) => kind === "placeholder" && text.startsWith("%"),
  );
  const needsDoubling =
    syntax === "json" && isPrintf && source.plain.includes("%%") && !target.plain.includes("%%");
  const edits = needsDoubling
    ? [...target.plain.matchAll(/%/g)].map(({ index }) => ({
        start: index,
        end: index + 1,
        text: "%%",
      }))
    : [];
  return edits.length === 0
    ? []
    : [
        {
          check: "symbols",
          detail: "% should be %%",
          problem: 'The percent sign is written "%%" in this text',
          edits,
        },
      ];
}

export function checkSigns(pair: TextPair): Finding[] {
  const { source, target, lang, sourceLang } = pair;
  const ownSigns = findSigns(target.plain);
  const sourceSigns = findSigns(source.plain);
  if (ownSigns.length === 0 && sourceSigns.length === 0) return [];

  const given = firstOfEach(ownSigns);
  const wanted = firstOfEach(sourceSigns);
  const isMirrored = isRightToLeft(lang) !== isRightToLeft(sourceLang);
  const mirrorOf = (id: string) => (isMirrored ? lookUp(mirroredArrows, id) : undefined);
  const holds = (signs: ReadonlyMap<string, Sign>, id: string) =>
    signs.has(id) || signs.has(mirrorOf(id) ?? id);
  const isSaidIn = (text: string, id: string) => lookUp(waysToWriteSign, id)?.test(text) ?? false;

  const missing = [...wanted.values()].filter(
    ({ id }) => !holds(given, id) && !isSaidIn(target.plain, id),
  );
  const extra = [...given.values()].filter(
    ({ id }) =>
      !holds(wanted, id) &&
      !isSaidIn(source.plain, id) &&
      !(id === "%" && source.text.includes("%")),
  );
  const isCurrency = ({ id }: Sign) => currencySign.test(id);
  const isConverted = missing.some(isCurrency) && extra.some(isCurrency);
  const isReported = (sign: Sign) => !(isConverted && isCurrency(sign));
  const [onlyMissing] = missing;
  const mayRepeat =
    missing.length === 1 &&
    extra.length === 0 &&
    onlyMissing !== undefined &&
    edgeSign.test(onlyMissing.id) &&
    mirrorOf(onlyMissing.id) === undefined &&
    sourceSigns.filter(({ id }) => id === onlyMissing.id).length === 1;

  return [
    ...missing.filter(isReported).map(
      (sign): Finding => ({
        check: "symbols",
        detail: `missing ${sign.id}`,
        problem: `The sign ${sign.text} is missing`,
        edits: mayRepeat ? repeatAtEdge(source.plain, target.plain, sign) : undefined,
      }),
    ),
    ...extra.filter(isReported).map(
      (sign): Finding => ({
        check: "symbols",
        detail: `extra ${sign.id}`,
        problem: `The sign ${sign.text} is not in the source`,
      }),
    ),
    ...checkDoubledPercent(pair),
  ];
}
