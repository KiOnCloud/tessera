import { describe, expect, test } from "vitest";
import { looksBranching, parseIcu } from "./icu";
import { blockingErrors, runChecks } from "./index";

const source = "{count, plural, one {# cup for {name}} other {# cups for {name}}}";
const check = (target: string, lang: string) =>
  runChecks({ source, target, lang, glossary: [], syntax: "icu" });

describe("reading a message", () => {
  test("a plural gives its variable and the variables inside its branches", () => {
    const parsed = parseIcu(source);
    expect(parsed).toMatchObject({ ok: true, hasBranches: true });
    if (!parsed.ok) return;
    expect(parsed.variables.map((variable) => variable.name)).toEqual(["count", "name", "name"]);
    for (const variable of parsed.variables) {
      expect(source.slice(variable.start, variable.end)).toBe(variable.name);
    }
  });

  test("select and selectordinal are branching too", () => {
    expect(parseIcu("{gender, select, female {She} other {They}} paid")).toMatchObject({
      ok: true,
      hasBranches: true,
    });
    expect(
      parseIcu("{place, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}"),
    ).toMatchObject({ ok: true, hasBranches: true });
  });

  test("a message with only simple placeholders has no branches", () => {
    expect(parseIcu("Pay {amount}")).toMatchObject({ ok: true, hasBranches: false });
    expect(looksBranching("Pay {amount}")).toBe(false);
    expect(looksBranching(source)).toBe(true);
  });

  test("a broken message says what is wrong", () => {
    expect(parseIcu("{count, plural, one {# cup}}")).toEqual({
      ok: false,
      error: 'Every plural or select needs an "other" branch.',
    });
    expect(parseIcu("{count, plural, one {# cup} other {# cups}")).toMatchObject({ ok: false });
  });
});

describe("checking a translated plural", () => {
  test("Polish with its four forms is accepted", () => {
    const polish =
      "{count, plural, one {# filiżanka dla {name}} few {# filiżanki dla {name}} many {# filiżanek dla {name}} other {# filiżanki dla {name}}}";
    expect(blockingErrors(check(polish, "pl"))).toEqual([]);
    expect(check(polish, "pl").find((entry) => entry.id === "icu")).toMatchObject({ ok: true });
  });

  test("Vietnamese with its single form is accepted", () => {
    expect(blockingErrors(check("{count, plural, other {# ly cho {name}}}", "vi"))).toEqual([]);
  });

  test("a translation without a plural is accepted when it keeps the variables", () => {
    expect(blockingErrors(check("{count} ly cho {name}", "vi"))).toEqual([]);
  });

  test("a translation whose syntax is broken blocks approval", () => {
    expect(blockingErrors(check("{count, plural, one {# ly cho {name}}}", "vi"))).toContain(
      'Every plural or select needs an "other" branch.',
    );
    const unclosed = check("{count, plural, other {# ly cho {name}}", "vi");
    expect(unclosed.find((entry) => entry.id === "icu")).toMatchObject({
      level: "error",
      ok: false,
    });
  });

  test("a translation that renames a variable blocks approval", () => {
    expect(blockingErrors(check("{count, plural, other {# ly cho {ten}}}", "vi"))).toEqual([
      "Missing {name}. Not in the source: {ten}.",
    ]);
  });

  test("a source without branches has no plural check", () => {
    const checks = runChecks({
      source: "Pay {amount}",
      target: "Trả {amount}",
      lang: "vi",
      glossary: [],
      syntax: "icu",
    });
    expect(checks.map((entry) => entry.id)).toEqual(["placeholders", "edge-spaces"]);
  });
});
