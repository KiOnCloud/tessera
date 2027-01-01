import { isSourceLanguage, sameLanguage } from "./file-format";
import { failAt } from "./text-edits";
import { FormatError, type ReadOptions } from "./types";
import {
  attributeOf,
  childElements,
  firstElement,
  readXml,
  textContent,
  type XmlElement,
} from "./xml";

export type XliffFile = { element: XmlElement; original: string; body: XmlElement | undefined };

export type XliffUnit = {
  id: string;
  element: XmlElement;
  parent: XmlElement;
  file: XliffFile;
  source: XmlElement | undefined;
  target: XmlElement | undefined;
  context: string | undefined;
};

export type XliffDocument = {
  root: XmlElement;
  files: XliffFile[];
  units: XliffUnit[];
  languages: string[];
};

export type XliffSide = "source" | "target";

const localName = (element: XmlElement) => element.name.slice(element.name.indexOf(":") + 1);

function contextOf(unit: XmlElement): string | undefined {
  const notes = childElements(unit, "note").map((note) => textContent(note).trim());
  const text = notes.filter((note) => note !== "").join("\n");
  return text === "" ? undefined : text;
}

export function readXliffDocument(source: string): XliffDocument {
  const root = readXml(source);
  if (localName(root) !== "xliff")
    failAt(source, root.start, "an XLIFF file must start with <xliff>.");
  const version = attributeOf(root, "version") ?? "1.2";
  if (!version.startsWith("1.")) {
    failAt(source, root.start, `this is XLIFF ${version}. Save it as XLIFF 1.2 and import again.`);
  }
  const files: XliffFile[] = [];
  const units: XliffUnit[] = [];
  const languages = new Map<string, string>();
  const collect = (parent: XmlElement, file: XliffFile) => {
    for (const element of childElements(parent)) {
      if (element.name !== "trans-unit") {
        collect(element, file);
        continue;
      }
      const id = attributeOf(element, "id");
      if (id === undefined) failAt(source, element.start, "<trans-unit> has no id.");
      units.push({
        id,
        element,
        parent,
        file,
        source: firstElement(element, "source"),
        target: firstElement(element, "target"),
        context: contextOf(element),
      });
    }
  };
  for (const element of childElements(root, "file")) {
    const original = attributeOf(element, "original") ?? "";
    const file = { element, original, body: firstElement(element, "body") };
    files.push(file);
    for (const attribute of ["source-language", "target-language"]) {
      const tag = attributeOf(element, attribute);
      if (tag) languages.set(tag.toLowerCase(), tag);
    }
    if (file.body !== undefined) collect(file.body, file);
  }
  if (files.length === 0)
    failAt(source, root.start, "an XLIFF file needs a <file> with its units.");
  return { root, files, units, languages: [...languages.values()] };
}

export function sideFor(document: XliffDocument, options: ReadOptions): XliffSide {
  const element = document.files[0]?.element;
  const sourceTag = element && attributeOf(element, "source-language");
  const targetTag = element && attributeOf(element, "target-language");
  if (targetTag && sameLanguage(targetTag, options.lang)) return "target";
  if (sourceTag) return sameLanguage(sourceTag, options.lang) ? "source" : "target";
  return isSourceLanguage(options) ? "source" : "target";
}

export function refuseOtherTarget(document: XliffDocument, options: ReadOptions): void {
  const element = document.files[0]?.element;
  const targetTag = element && attributeOf(element, "target-language");
  if (sideFor(document, options) !== "target" || !targetTag) return;
  if (!sameLanguage(targetTag, options.lang)) {
    throw new FormatError(
      `The file holds the translation into "${targetTag}", so texts in "${options.lang}" cannot go into it.`,
    );
  }
}
