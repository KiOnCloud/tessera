const MARKUP = /<\/?[a-zA-Z][^<>]*>/g;
const segmenters = new Map<string, Intl.Segmenter>();

function segmenterFor(lang: string): Intl.Segmenter {
  const known = segmenters.get(lang);
  if (known !== undefined) return known;
  const supported = (() => {
    try {
      return Intl.Segmenter.supportedLocalesOf(lang);
    } catch {
      return [];
    }
  })();
  const segmenter = new Intl.Segmenter(supported.length === 0 ? "en" : lang, {
    granularity: "word",
  });
  segmenters.set(lang, segmenter);
  return segmenter;
}

export function countWords(text: string, lang: string): number {
  let words = 0;
  for (const { isWordLike } of segmenterFor(lang).segment(text.replace(MARKUP, " "))) {
    if (isWordLike) words++;
  }
  return words;
}
