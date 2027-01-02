import { afterAll, describe, expect, test } from "vitest";
import { createParser } from "./check-comments.mjs";
import {
  findLiteralText,
  findUsedKeys,
  findValueProblems,
  unusedKeys,
  valueNames,
} from "./check-interface-text.mjs";

const parser = createParser();
afterAll(() => {
  parser.close();
});

const page = "apps/web/src/routes/page.tsx";

/** @param {string} text */
const literals = (text, file = page) =>
  findLiteralText(parser, file, text).map((literal) => literal.text);

describe("literal text", () => {
  test("text between tags is reported with its line", () => {
    expect(
      findLiteralText(parser, page, "const a = (\n  <p>\n    Hello there\n  </p>\n);\n"),
    ).toEqual([{ line: 3, text: "Hello there" }]);
  });

  test("signs, numbers and entities are not text", () => {
    expect(literals("const a = <p>· 12% &nbsp; {name} —</p>;")).toEqual([]);
  });

  test("strings in braces are reported, whichever branch they are in", () => {
    expect(
      literals('const a = <p>{busy ? "Saving" : t("common.save")}{error ?? "Failed"}</p>;'),
    ).toEqual(["Saving", "Failed"]);
  });

  test("attributes that people read or hear are reported", () => {
    expect(
      literals(
        `const a = <Field label="Name" hint={\`Up to \${max} signs\`} aria-label={on ? "On" : t("x.y")} />;`,
      ),
    ).toEqual(["Name", "Up to", "signs", "On"]);
  });

  test("attributes that only the browser reads are left alone", () => {
    expect(literals('const a = <input type="email" className="big field" name="lang" />;')).toEqual(
      [],
    );
  });

  test("labels in a list of options are reported", () => {
    expect(literals('const options = [{ value: "a", label: "First" }];')).toEqual(["First"]);
    expect(literals('const options = [{ value: "a", label: "status.all" }];')).toEqual([]);
  });

  test("a sentence kept in a constant or passed to a function is reported", () => {
    expect(literals('const HINT = "Separate tags with a comma";')).toEqual([
      "Separate tags with a comma",
    ]);
    expect(literals(`setNotice(\`Stopped early. \${why}\`);`)).toEqual(["Stopped early."]);
    expect(literals('throw new Error("too large");')).toEqual(["too large"]);
  });

  test("text for the console and for API routes is not shown in the interface", () => {
    expect(literals('console.warn("The theme is not stored");')).toEqual([]);
    expect(
      literals('const reason = "Checks the session itself";', "apps/web/src/routes/api/auth.ts"),
    ).toEqual([]);
  });

  test("the product name is allowed everywhere, other names only in their file", () => {
    expect(literals("const a = <p>Tessera</p>;")).toEqual([]);
    expect(literals('const a = { vi: "Tiếng Việt" };')).toEqual(["Tiếng Việt"]);
    expect(
      literals(
        'const a = { vi: "Tiếng Việt" };',
        "apps/web/src/components/strings/language-name.ts",
      ),
    ).toEqual([]);
  });
});

describe("values", () => {
  test("names are read from arguments, also inside a plural branch", () => {
    expect(
      valueNames("{count, plural, one {# key of {name}} other {# keys of {name}}} in {place}"),
    ).toEqual(["count", "name", "place"]);
  });

  const catalogue = { "a.named": "Edit {name}", "a.plain": "Save" };
  /** @param {string} text */
  const problems = (text) => findValueProblems(parser, page, text, catalogue);

  test("a missing and an unknown value are reported", () => {
    expect(problems('t("a.named", { nme: 1 });')).toEqual([
      { line: 1, key: "a.named", missing: ["name"], unknown: ["nme"] },
    ]);
    expect(problems('const a = <RichText id="a.named" parts={parts} />;')).toHaveLength(1);
    expect(problems('const a = { key: "a.named" };')).toHaveLength(1);
  });

  test("matching values pass, and values built elsewhere are not judged", () => {
    expect(problems('t("a.named", { name }); t("a.plain"); t("a.named", values);')).toEqual([]);
  });
});

test("a key counts as used when it is written in full or fits a template", () => {
  const used = findUsedKeys(
    parser,
    page,
    `t("a.one"); t(\`b.\${kind}.title\`); t(\`c.\${event}\`);`,
  );
  expect(unusedKeys(["a.one", "a.two", "b.x.title", "b.x.button", "c.key.added"], used)).toEqual([
    "a.two",
    "b.x.button",
  ]);
});
