import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { cleanComment, commentParts, namePeople, spokenComment } from "./comments";

const ann = { id: "a", name: "Ann", inside: true };
const annLee = { id: "al", name: "Ann Lee", inside: true };
const linh = { id: "l", name: "Linh Trần", inside: true };
const otherLinh = { id: "l2", name: "Linh Trần", inside: true };
const guest = { id: "g", name: "Gus", inside: false };
const everyone = [ann, annLee, linh, guest];
const names = new Map(everyone.map(({ id, name }) => [id, name]));
const spoken = (stored: string) => spokenComment(stored, (id) => names.get(id) ?? "?");

describe("naming people in a comment", () => {
  test("the longest name counts, whatever its case, and punctuation ends it", () => {
    const named = namePeople("@ann lee, ask @Ann. Or @LINH TRẦN?", everyone);
    expect(named.people).toEqual(["al", "a", "l"]);
    expect(spoken(named.stored)).toBe("@Ann Lee, ask @Ann. Or @Linh Trần?");
  });

  test("an address, a longer word and an unknown name stay text", () => {
    const text = "write to me@ann.test, @Anna, @media or @";
    expect(namePeople(text, everyone)).toEqual({
      stored: text,
      people: [],
      outside: [],
      unclear: [],
    });
  });

  test("a person without access to the project is reported and stays text", () => {
    expect(namePeople("@Gus can you look?", everyone)).toMatchObject({
      stored: "@Gus can you look?",
      people: [],
      outside: ["Gus"],
    });
  });

  test("one name of two people needs to be picked", () => {
    const both = [linh, otherLinh];
    expect(namePeople("@Linh Trần?", both)).toMatchObject({ people: [], unclear: ["Linh Trần"] });
    expect(namePeople("@Linh Trần and @Linh Trần", both, ["l2", "l"]).people).toEqual(["l2", "l"]);
  });

  test("a name of somebody inside wins over the same name outside", () => {
    expect(namePeople("@Ann", [{ ...ann, id: "x", inside: false }, ann]).people).toEqual(["a"]);
  });
});

test("what nobody types is cleaned away, and lines stay lines", () => {
  expect(cleanComment(" a\r\nb\u2028c\u0000\uE000l\uE001\t ")).toBe("a\nb\ncl");
});

test("a comment without names is read back as it was written", async () => {
  await fc.assert(
    fc.property(fc.string({ unit: "grapheme" }), (typed) => {
      const text = cleanComment(typed);
      const { stored } = namePeople(text, []);
      expect(spokenComment(stored, () => "?")).toBe(text);
      expect(commentParts(stored).every((part) => part.kind === "text")).toBe(true);
    }),
  );
});

test("named people keep their place between any words", async () => {
  const word = fc.constantFrom("see", "@Ann", "@Ann Lee", "@Linh Trần", "(ok)", "\n");
  await fc.assert(
    fc.property(fc.array(word), (words) => {
      const text = words.join(" ");
      const named = namePeople(text, everyone);
      expect(spoken(named.stored)).toBe(text);
      const people = commentParts(named.stored).filter((part) => part.kind === "person");
      expect(people).toHaveLength(words.filter((entry) => entry.startsWith("@")).length);
    }),
  );
});
