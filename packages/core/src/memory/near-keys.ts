const PARTS = /\p{Lu}?[\p{Ll}\p{Lo}\p{M}]+|\p{Lu}+(?!\p{Ll})|\p{N}+/gu;
const FEW_KEYS = 20;

const partsOf = (name: string): string[] => name.match(PARTS) ?? [];

function sharedParts(a: readonly string[], b: readonly string[]): number {
  let shared = 0;
  while (shared < a.length && shared < b.length && a[shared] === b[shared]) shared += 1;
  return shared;
}

export function nearKeys<Key extends { name: string }>(
  name: string,
  around: readonly Key[],
  limit: number,
): Key[] {
  const own = partsOf(name);
  const least = around.length <= FEW_KEYS ? 0 : 1;
  const place = around.filter((key) => key.name < name).length;
  return around
    .map((key, index) => ({
      key,
      shared: sharedParts(own, partsOf(key.name)),
      distance: index < place ? place - index : index - place + 1,
    }))
    .filter(({ key, shared }) => key.name !== name && shared >= least)
    .sort((a, b) => b.shared - a.shared || a.distance - b.distance)
    .slice(0, limit)
    .map(({ key }) => key);
}
