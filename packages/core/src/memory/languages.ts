const partsOf = (tag: string) => tag.toLowerCase().split(/[-_]/);

const WRITTEN_IN_SEVERAL_SCRIPTS = new Set(["zh", "sr", "uz", "az", "pa", "mn", "kk"]);

export function matchLanguage(tag: string, languages: readonly string[]): string | null {
  const wanted = partsOf(tag);
  const same = languages.find((lang) => partsOf(lang).join("-") === wanted.join("-"));
  if (same !== undefined) return same;
  const [primary = ""] = wanted;
  if (WRITTEN_IN_SEVERAL_SCRIPTS.has(primary)) return null;
  const [related, ...others] = languages.filter((lang) => partsOf(lang)[0] === primary);
  if (related === undefined || others.length > 0) return null;
  return wanted.length === 1 || partsOf(related).length === 1 ? related : null;
}
