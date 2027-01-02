import type { Finding } from "./finding";
import { describeNumbers } from "./plural-rules";
import { isForOneNumber, type TextPair, type VisibleText } from "./visible-text";

const placeholdersIn = ({ tokens }: VisibleText): ReadonlySet<string> =>
  new Set(tokens.flatMap(({ name }) => name ?? []));

export function checkEmptyBranch({ source, target }: TextPair): Finding[] {
  if (target.branch === null || target.text.trim() !== "" || source.text.trim() === "") return [];
  if (isForOneNumber(target)) return [];
  return [
    {
      check: "empty-branch",
      detail: target.branch.name,
      problem: `The branch "${target.branch.name}" is empty`,
    },
  ];
}

export function checkBranchPlaceholders(pairs: readonly TextPair[]): Finding[] {
  const usedSomewhere = new Set(
    pairs.flatMap(({ target }) => [
      ...placeholdersIn(target),
      ...(target.branch === null ? [] : [`{${target.branch.argument}}`]),
    ]),
  );
  return pairs.flatMap(({ source, sourceOfLastNumber, target }) => {
    const { branch } = target;
    if (branch === null || target.text.trim() === "") return [];
    const own = placeholdersIn(target);
    const needed = new Set(placeholdersIn(source));
    const number = `{${branch.argument}}`;
    if (branch.isPlural && isForOneNumber(target)) needed.delete(number);
    else if (branch.isPlural && placeholdersIn(sourceOfLastNumber).has(number)) needed.add(number);

    return [...needed]
      .filter((name) => !own.has(name) && usedSomewhere.has(name))
      .map((name): Finding => {
        const numbers =
          name === number && branch.numbers.length > 1
            ? `, which stands for ${describeNumbers(branch.numbers)}`
            : "";
        return {
          check: "branch-placeholders",
          detail: `missing ${name} in ${branch.name}`,
          problem: `${name} is missing in the branch "${branch.name}"${numbers}`,
        };
      });
  });
}

const unnumberedPrintf = /^%[^%$]*$/;

const printfOrder = ({ tokens }: VisibleText) =>
  tokens.flatMap(({ kind, name }) =>
    kind === "placeholder" && name !== undefined && unnumberedPrintf.test(name) ? [name] : [],
  );

export function checkPlaceholderOrder({ source, target }: TextPair): Finding[] {
  const wanted = printfOrder(source);
  const given = printfOrder(target);
  const hasSamePlaceholders = [...wanted].sort().join() === [...given].sort().join();
  if (!hasSamePlaceholders || wanted.join() === given.join()) return [];
  const numbered = wanted.map((name, index) => `%${index + 1}$${name.slice(1)}`);
  return [
    {
      check: "placeholder-order",
      detail: given.join(" "),
      problem: `The placeholders changed places and would print the wrong values. In a new order they are written ${numbered.join(" and ")}`,
    },
  ];
}
