import { Unholdable } from "./file-format";
import { categoryOf } from "./plurals";

export type PluralRule = { count: number; formula: string; indexOf(number: number): number };

type Formula = (number: number) => number;
type Operator = { strength: number; apply(left: number, right: number): number };

const MAX_FORMULA_LENGTH = 600;
const HIGHEST_COMPARED = 200;
export const COMPARED_NUMBERS = Array.from({ length: HIGHEST_COMPARED + 1 }, (_, number) => number);

const OPERATORS: ReadonlyMap<string, Operator> = new Map([
  ["||", { strength: 1, apply: (left, right) => Number(left !== 0 || right !== 0) }],
  ["&&", { strength: 2, apply: (left, right) => Number(left !== 0 && right !== 0) }],
  ["==", { strength: 3, apply: (left, right) => Number(left === right) }],
  ["!=", { strength: 3, apply: (left, right) => Number(left !== right) }],
  ["<", { strength: 4, apply: (left, right) => Number(left < right) }],
  [">", { strength: 4, apply: (left, right) => Number(left > right) }],
  ["<=", { strength: 4, apply: (left, right) => Number(left <= right) }],
  [">=", { strength: 4, apply: (left, right) => Number(left >= right) }],
  ["+", { strength: 5, apply: (left, right) => left + right }],
  ["-", { strength: 5, apply: (left, right) => left - right }],
  ["*", { strength: 6, apply: (left, right) => left * right }],
  ["/", { strength: 6, apply: (left, right) => Math.trunc(left / right) }],
  ["%", { strength: 6, apply: (left, right) => left % right }],
]);

const unreadable = () => new Unholdable("has plurals, and the Plural-Forms of the file are broken");

function parseFormula(formula: string): Formula {
  const tokens = formula.match(/\d+|[|&=!<>]=|\|\||&&|\S/g) ?? [];
  let at = 0;

  const expect = (token: string) => {
    if (tokens[at] !== token) throw unreadable();
    at++;
  };
  const readOperand = (): Formula => {
    const token = tokens[at++] ?? "";
    if (token === "n") return (number) => number;
    if (/^\d+$/.test(token)) return () => Number(token);
    if (token === "!") {
      const operand = readOperand();
      return (number) => Number(operand(number) === 0);
    }
    if (token !== "(") throw unreadable();
    const inner = readChoice();
    expect(")");
    return inner;
  };
  const readOperation = (weakest: number): Formula => {
    let left = readOperand();
    for (;;) {
      const operator = OPERATORS.get(tokens[at] ?? "");
      if (operator === undefined || operator.strength < weakest) return left;
      at++;
      const first = left;
      const second = readOperation(operator.strength + 1);
      left = (number) => operator.apply(first(number), second(number));
    }
  };
  const readChoice = (): Formula => {
    const condition = readOperation(1);
    if (tokens[at] !== "?") return condition;
    at++;
    const whenTrue = readChoice();
    expect(":");
    const whenFalse = readChoice();
    return (number) => (condition(number) !== 0 ? whenTrue(number) : whenFalse(number));
  };

  const parsed = readChoice();
  if (at < tokens.length) throw unreadable();
  return parsed;
}

export function readPluralRule(header: string): PluralRule {
  const [, digits, formula] =
    /^\s*nplurals\s*=\s*(\d{1,2})\s*;\s*plural\s*=([^;]+)/.exec(header) ?? [];
  if (formula === undefined || formula.length > MAX_FORMULA_LENGTH) throw unreadable();
  const count = Number(digits);
  const indexOf = parseFormula(formula);
  const isComplete = COMPARED_NUMBERS.map(indexOf).every(
    (index) => Number.isInteger(index) && index >= 0 && index < count,
  );
  if (!isComplete) throw unreadable();
  return { count, formula: formula.trim(), indexOf };
}

const TEENS_APART = "(n%100<10 || n%100>=20)";
const FEW_OF_SLAVIC = `n%10>=2 && n%10<=4 && ${TEENS_APART}`;
const ONE_OF_SLAVIC = "n%10==1 && n%100!=11";

const CONDITIONS: readonly (readonly [category: string, condition: string][])[] = [
  [],
  [["one", "n==1"]],
  [["one", "n<2"]],
  [["one", ONE_OF_SLAVIC]],
  [["one", "n<2 || (n>=11 && n<=99)"]],
  [["one", "n%10!=4 && n%10!=6 && n%10!=9"]],
  [
    ["one", "n==1"],
    ["few", "n>=2 && n<=4"],
  ],
  [
    ["one", ONE_OF_SLAVIC],
    ["few", FEW_OF_SLAVIC],
  ],
  [
    ["one", "n==1"],
    ["few", FEW_OF_SLAVIC],
  ],
  [
    ["one", "n==1"],
    ["few", "n==0 || (n%100>=1 && n%100<=19)"],
  ],
  [
    ["one", "n%10==1 && (n%100<11 || n%100>19)"],
    ["few", "n%10>=2 && (n%100<11 || n%100>19)"],
  ],
  [
    ["one", "n<2"],
    ["few", "n>=2 && n<=10"],
  ],
  [
    ["one", "n==1"],
    ["two", "n==2"],
  ],
  [
    ["zero", "n==0"],
    ["one", "n==1"],
  ],
  [
    ["zero", "n%10==0 || (n%100>=11 && n%100<=19)"],
    ["one", ONE_OF_SLAVIC],
  ],
  [
    ["one", "n%100==1"],
    ["two", "n%100==2"],
    ["few", "n%100==3 || n%100==4"],
  ],
  [
    ["one", "n==1 || n==11"],
    ["two", "n==2 || n==12"],
    ["few", "n>=3 && n<=19"],
  ],
  [
    ["one", "n%10==1"],
    ["two", "n%10==2"],
    ["few", "n%20==0"],
  ],
  [
    ["one", "n%10==1 && n%100!=11 && n%100!=71 && n%100!=91"],
    ["two", "n%10==2 && n%100!=12 && n%100!=72 && n%100!=92"],
    [
      "few",
      `(n%10==3 || n%10==4 || n%10==9) && ${TEENS_APART} && (n%100<70 || n%100>79) && n%100<90`,
    ],
  ],
  [
    ["one", "n%10==1 && (n%100<11 || n%100>19)"],
    ["two", "n==2"],
    ["few", "n%10>=2 && (n%100<11 || n%100>19)"],
  ],
  [
    ["zero", "n==0"],
    ["one", "n==1"],
    ["two", "n%20==2"],
    ["few", "n%20==3"],
    ["many", "n%20==1"],
  ],
  [
    ["one", "n==1"],
    ["two", "n==2"],
    ["few", "n>=3 && n<=6"],
    ["many", "n>=7 && n<=10"],
  ],
  [
    ["one", "n==1"],
    ["two", "n==2"],
    ["few", "n==0 || (n%100>=3 && n%100<=10)"],
    ["many", "n%100>=11 && n%100<=19"],
  ],
  [
    ["zero", "n==0"],
    ["one", "n==1"],
    ["two", "n==2"],
    ["few", "n%100>=3 && n%100<=10"],
    ["many", "n%100>=11"],
  ],
  [
    ["zero", "n==0"],
    ["one", "n==1"],
    ["two", "n==2"],
    ["few", "n==3"],
    ["many", "n==6"],
  ],
];

const USUAL_SPELLINGS = new Map([
  ["(n==1) ? 0 : 1", "(n != 1)"],
  ["(n<2) ? 0 : 1", "(n > 1)"],
]);
const LAST_CATEGORIES = ["other", "many"];

function ruleFrom(conditions: readonly (readonly [string, string])[]): PluralRule {
  const count = conditions.length + 1;
  const choices = conditions.map(([, condition], index) => `(${condition}) ? ${index} : `);
  const written = `${choices.join("")}${count - 1}`;
  const formula = USUAL_SPELLINGS.get(written) ?? written;
  return { count, formula, indexOf: parseFormula(formula) };
}

function findRule(lang: string): PluralRule {
  const wanted = COMPARED_NUMBERS.map((number) => categoryOf(number, lang));
  for (const conditions of CONDITIONS) {
    const rule = ruleFrom(conditions);
    for (const last of LAST_CATEGORIES) {
      const names = [...conditions.map(([category]) => category), last];
      if (wanted.every((category, number) => names[rule.indexOf(number)] === category)) return rule;
    }
  }
  throw new Unholdable(`is a plural, and the Plural-Forms for "${lang}" are not known`);
}

const rulesByLanguage = new Map<string, PluralRule>();

export function pluralRuleFor(lang: string): PluralRule {
  const known = rulesByLanguage.get(lang);
  if (known !== undefined) return known;
  const rule = lang === "" ? ruleFrom([["one", "n==1"]]) : findRule(lang);
  rulesByLanguage.set(lang, rule);
  return rule;
}

export const headerOf = ({ count, formula }: PluralRule) => `nplurals=${count}; plural=${formula};`;
