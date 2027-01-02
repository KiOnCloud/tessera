import { defineTextFormat, type FileEditor, hasExtension, Unholdable } from "./file-format";
import { applyEdits, type Edit, failAt, indentBefore, newlineOf } from "./text-edits";
import type { Entry } from "./types";
import {
  appendEdits,
  attributeOf,
  childElements,
  escapeXml,
  escapeXmlAttribute,
  firstElement,
  indentInside,
  indentUnit,
  readXml,
  removalEdits,
  setContentEdit,
  textContent,
  type XmlElement,
} from "./xml";

const DESIGNER_PREFIX = ">>";
const ASSEMBLY =
  "System.Windows.Forms, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089";

const header = (name: string, value: string) =>
  `  <resheader name="${name}">\n    <value>${value}</value>\n  </resheader>\n`;

const NEW_FILE = [
  '<?xml version="1.0" encoding="utf-8"?>\n<root>\n',
  header("resmimetype", "text/microsoft-resx"),
  header("version", "2.0"),
  header("reader", `System.Resources.ResXResourceReader, ${ASSEMBLY}`),
  header("writer", `System.Resources.ResXResourceWriter, ${ASSEMBLY}`),
  "</root>\n",
].join("");

const isText = (element: XmlElement) => {
  const type = attributeOf(element, "type");
  return (
    !element.attributes.has("mimetype") &&
    (type === undefined || type.startsWith("System.String")) &&
    !(attributeOf(element, "name") ?? "").startsWith(DESIGNER_PREFIX)
  );
};

function openResx(source: string): FileEditor<string> {
  const root = readXml(source);
  if (root.name !== "root") failAt(source, root.start, "a .resx file must start with <root>.");
  const newline = newlineOf(source);
  const unit = indentUnit(source, root);
  const elements = new Map<string, XmlElement>();
  const others = new Set<string>();
  const entries: Entry[] = [];
  for (const element of childElements(root, "data")) {
    const name = attributeOf(element, "name");
    if (name === undefined) failAt(source, element.start, "<data> has no name.");
    if (!isText(element)) {
      others.add(name);
      continue;
    }
    const value = firstElement(element, "value");
    const comment = firstElement(element, "comment");
    const context = comment === undefined ? "" : textContent(comment).trim();
    elements.set(name, element);
    entries.push({
      name,
      text: value === undefined ? "" : textContent(value),
      ...(context === "" ? {} : { context }),
    });
  }
  const edits: Edit[] = [];
  const blocks: string[] = [];
  const indent = indentInside(source, root, unit);

  return {
    entries,
    losses: [],
    has: (name) => elements.has(name),
    set(name, text) {
      const element = elements.get(name);
      if (element === undefined) return undefined;
      const content = escapeXml(text, newline);
      const value = firstElement(element, "value");
      if (value !== undefined) {
        edits.push(setContentEdit(source, value, content));
        return undefined;
      }
      const inner = (indentBefore(source, element.start) ?? "") + unit;
      edits.push(...appendEdits(source, element, [`<value>${content}</value>`], inner));
      return undefined;
    },
    add({ name, text, context }) {
      if (others.has(name)) throw new Unholdable("is not a text in the file");
      const inner = newline + indent + unit;
      const comment =
        context === undefined ? "" : `${inner}<comment>${escapeXml(context, newline)}</comment>`;
      blocks.push(
        `<data name="${escapeXmlAttribute(name)}" xml:space="preserve">${inner}<value>${escapeXml(text, newline)}</value>${comment}${newline}${indent}</data>`,
      );
      return undefined;
    },
    remove(name) {
      const element = elements.get(name);
      if (element !== undefined) edits.push(...removalEdits(source, element, null));
    },
    finish: () => applyEdits(source, [...edits, ...appendEdits(source, root, blocks, indent)]),
  };
}

export const resx = defineTextFormat({
  id: "resx",
  extension: "resx",
  keepsContext: true,
  detect(text, filename) {
    if (hasExtension(filename, "resx")) return readXml(text).name === "root";
    return /<root[\s>]/.test(text) && /<resheader\s/.test(text) && readXml(text).name === "root";
  },
  blank: () => NEW_FILE,
  open: openResx,
});
