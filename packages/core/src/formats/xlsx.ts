import { decodeText } from "./encoding";
import { defineBinaryFormat, type OpenOptions, Unholdable } from "./file-format";
import {
  type Grid,
  type GridChanges,
  hasTranslations,
  languagesOfTables,
  MAX_CELLS,
  newTableHeader,
  openTables,
} from "./tables";
import { applyEdits, type Edit, lineIndentAt } from "./text-edits";
import { FormatError, type WriteOptions } from "./types";
import {
  attributeOf,
  childElements,
  escapeXml,
  readXml,
  textContent,
  type XmlElement,
} from "./xml";
import { packZip, unpackZip } from "./zip";

type Row = { element: XmlElement; number: number; cells: Map<number, XmlElement> };
type Sheet = { path: string; source: string; root: XmlElement; lines: Row[]; grid: Grid };
type Workbook = { files: Map<string, Uint8Array>; sheets: Sheet[] };

const MAX_CELL_TEXT = 32_767;
const MAX_REPEATED_TEXT = 20_000_000;
const MAX_COLUMNS = 16_384;
const OLD_EXCEL = [0xd0, 0xcf];
const ESCAPED_CHARACTER = /_x([0-9a-fA-F]{4})_/g;
const NEEDS_ESCAPE = /_(?=x[0-9a-fA-F]{4}_)|(?![\t\n])\p{Cc}|[\uFFFE\uFFFF]/gu;

const unescapeCharacters = (text: string) =>
  text.replace(ESCAPED_CHARACTER, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );

const escapeCharacters = (text: string) =>
  text.replace(
    NEEDS_ESCAPE,
    (found) => `_x${found.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}_`,
  );

const localName = ({ name }: XmlElement) => name.slice(name.indexOf(":") + 1);
const childrenNamed = (element: XmlElement | undefined, name: string) =>
  element === undefined ? [] : childElements(element).filter((child) => localName(child) === name);

const richText = (element: XmlElement) =>
  [
    ...childrenNamed(element, "t"),
    ...childrenNamed(element, "r").flatMap((run) => childrenNamed(run, "t")),
  ]
    .map((part) => unescapeCharacters(textContent(part)))
    .join("");

function columnNumber(reference: string): number | undefined {
  const letters = /^[A-Z]{1,3}/.exec(reference)?.[0];
  if (letters === undefined) return undefined;
  return [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

function columnLetters(column: number): string {
  const rest = Math.floor(column / 26);
  const last = String.fromCharCode(65 + (column % 26));
  return rest === 0 ? last : columnLetters(rest - 1) + last;
}

const notAWorkbook = () =>
  new FormatError("The file is not an Excel workbook (.xlsx). Save it as .xlsx and try again.");

function pathOf(target: string): string {
  const parts: string[] = [];
  for (const part of (target.startsWith("/") ? target.slice(1) : `xl/${target}`).split("/")) {
    if (part === "..") parts.pop();
    else if (part !== ".") parts.push(part);
  }
  return parts.join("/");
}

class SheetReader {
  private cellCount = 0;
  private repeatedText = 0;

  constructor(private readonly sharedTexts: readonly string[]) {}

  read(path: string, source: string): Sheet | undefined {
    const root = readXml(source);
    const [body] = childrenNamed(root, "sheetData");
    if (body === undefined) return undefined;
    const rows: string[][] = [];
    const lines: Row[] = [];
    const broken = new Map<string, string>();
    const locked = new Set<string>();
    let number = 0;
    for (const element of childrenNamed(body, "row")) {
      number = Number(attributeOf(element, "r") ?? number + 1);
      const row: string[] = [];
      const cells = new Map<number, XmlElement>();
      let column = -1;
      for (const cell of childrenNamed(element, "c")) {
        column = columnNumber(attributeOf(cell, "r") ?? "") ?? column + 1;
        if (++this.cellCount > MAX_CELLS || column >= MAX_COLUMNS) {
          throw new FormatError("The workbook has too many cells. Split it into several files.");
        }
        const place = `${rows.length},${column}`;
        const text = this.textOf(cell);
        cells.set(column, cell);
        if (attributeOf(cell, "t") === "e") broken.set(place, `has the error ${text} in its cell`);
        else row[column] = text;
        if (childrenNamed(cell, "f").length > 0) locked.add(place);
      }
      lines.push({ element, number, cells });
      rows.push(Array.from(row, (text) => text ?? ""));
    }
    const grid: Grid = {
      rows,
      brokenCell: (row, column) => broken.get(`${row},${column}`),
      lockedCell: (row, column) =>
        locked.has(`${row},${column}`) ? "is the result of a formula in the workbook" : undefined,
      refuse(row, column, message) {
        const cell = `${columnLetters(column)}${lines[row]?.number ?? row + 1}`;
        throw new FormatError(`Cell ${cell} of ${path}: ${message}`);
      },
    };
    return { path, source, root, lines, grid };
  }

  private textOf(cell: XmlElement): string {
    const type = attributeOf(cell, "t");
    if (type === "inlineStr") return childrenNamed(cell, "is").map(richText).join("");
    const [value] = childrenNamed(cell, "v");
    if (value === undefined) return "";
    const text = textContent(value);
    if (type === "str") return unescapeCharacters(text);
    if (type === "b") return text === "1" ? "TRUE" : "FALSE";
    if (type !== "s") return text;
    const shared = this.sharedTexts[Number(text)] ?? "";
    this.repeatedText += shared.length;
    if (this.repeatedText > MAX_REPEATED_TEXT) {
      throw new FormatError("The workbook has too much text. Split it into several files.");
    }
    return shared;
  }
}

function readWorkbook(bytes: Uint8Array): Workbook {
  if (OLD_EXCEL.every((byte, index) => bytes[index] === byte)) {
    throw new FormatError(
      "The file is an old .xls workbook or has a password. Save it as .xlsx without a password.",
    );
  }
  const files = unpackZip(bytes);
  const textOf = (path: string): string | undefined => {
    const file = files.get(path);
    return file === undefined ? undefined : decodeText(file, false).text;
  };
  const book = textOf("xl/workbook.xml");
  const relations = textOf("xl/_rels/workbook.xml.rels");
  if (book === undefined || relations === undefined) throw notAWorkbook();

  const parts = new Map<string, { type: string; path: string }>();
  for (const relation of childrenNamed(readXml(relations), "Relationship")) {
    const type = attributeOf(relation, "Type") ?? "";
    const path = pathOf(attributeOf(relation, "Target") ?? "");
    parts.set(attributeOf(relation, "Id") ?? "", { type, path });
  }
  const sharedPart = [...parts.values()].find(({ type }) => type.endsWith("/sharedStrings"));
  const shared = sharedPart === undefined ? undefined : textOf(sharedPart.path);
  const sharedTexts =
    shared === undefined ? [] : childrenNamed(readXml(shared), "si").map(richText);

  const reader = new SheetReader(sharedTexts);
  const sheets: Sheet[] = [];
  for (const list of childrenNamed(readXml(book), "sheets")) {
    for (const element of childrenNamed(list, "sheet")) {
      const id = [...element.attributes].find(([name]) => name.endsWith(":id"))?.[1].value ?? "";
      const part = parts.get(id);
      const source = part?.type.endsWith("/worksheet") ? textOf(part.path) : undefined;
      if (part === undefined || source === undefined) continue;
      const sheet = reader.read(part.path, source);
      if (sheet !== undefined && hasTranslations(sheet.grid.rows)) sheets.push(sheet);
    }
  }
  if (sheets.length === 0) {
    throw new FormatError(
      'No sheet names its columns in the first row, such as "key", "context" and "en".',
    );
  }
  return { files, sheets };
}

function checkText(text: string): void {
  const escaped = escapeCharacters(text);
  if (escaped.length > MAX_CELL_TEXT) {
    throw new Unholdable("has more than 32,767 characters, which is what a cell of Excel holds");
  }
  escapeXml(escaped, "\n");
}

function cellXml(prefix: string, reference: string, style: string | undefined, text: string) {
  const start = `<${prefix}c r="${reference}"${style === undefined ? "" : ` s="${style}"`}`;
  if (text === "") return `${start}/>`;
  const content = escapeXml(escapeCharacters(text), "\n");
  return `${start} t="inlineStr"><${prefix}is><${prefix}t xml:space="preserve">${content}</${prefix}t></${prefix}is></${prefix}c>`;
}

const styleOf = (cell: XmlElement | undefined) =>
  cell === undefined ? undefined : attributeOf(cell, "s");

function columnStyle(root: XmlElement, column: number): string | undefined {
  const match = childrenNamed(root, "cols")
    .flatMap((columns) => childrenNamed(columns, "col"))
    .find(
      (range) =>
        Number(attributeOf(range, "min")) <= column + 1 &&
        Number(attributeOf(range, "max")) >= column + 1,
    );
  return match === undefined ? undefined : attributeOf(match, "style");
}

function changeRow(
  { source }: Sheet,
  { element, number, cells }: Row,
  changed: ReadonlyMap<number, string>,
  prefix: string,
): Edit[] {
  const edits: Edit[] = [];
  const added: { column: number; xml: string }[] = [];
  const styleNear = (column: number) => {
    const before = [...cells.keys()].filter((known) => known < column);
    return styleOf(cells.get(column) ?? cells.get(Math.max(-1, ...before)));
  };
  for (const [column, text] of changed) {
    const reference = `${columnLetters(column)}${number}`;
    const xml = cellXml(prefix, reference, styleNear(column), text);
    const cell = cells.get(column);
    if (cell === undefined) added.push({ column, xml });
    else edits.push({ start: cell.start, end: cell.end, text: xml });
  }
  for (const { column, xml } of added.sort((a, b) => a.column - b.column)) {
    const next = [...cells].find(([known]) => known > column)?.[1];
    const at = next?.start ?? element.contentEnd;
    edits.push({ start: at, end: at, text: xml });
  }
  const spans = /\s+spans="[^"]*"/.exec(source.slice(element.start, element.contentStart));
  if (added.length > 0 && spans !== null) {
    const start = element.start + spans.index;
    edits.push({ start, end: start + spans[0].length, text: "" });
  }
  return edits;
}

function writeSheet(sheet: Sheet, changes: GridChanges): string {
  const { source, root, lines } = sheet;
  const edits: Edit[] = [];
  const colon = root.name.indexOf(":");
  const prefix = root.name.slice(0, colon + 1);
  lines.forEach((line, index) => {
    if (changes.removed.has(index)) {
      edits.push({ start: line.element.start, end: line.element.end, text: "" });
      return;
    }
    const changed = changes.cells.get(index);
    if (changed !== undefined) edits.push(...changeRow(sheet, line, changed, prefix));
  });

  const last = lines.at(-1);
  if (last === undefined) return source;
  const isHeader = lines.length === 1;
  const rows = changes.added.map((row, index) => {
    const number = last.number + 1 + index;
    const cells = row.flatMap((text, column) => {
      if (text === "") return [];
      const style = isHeader ? columnStyle(root, column) : styleOf(last.cells.get(column));
      return [cellXml(prefix, `${columnLetters(column)}${number}`, style, text)];
    });
    return `<${prefix}row r="${number}">${cells.join("")}</${prefix}row>`;
  });
  if (rows.length > 0) {
    const { start, end } = last.element;
    const isOnOwnLine = source.slice(0, start).trimEnd().length < start;
    const gap = isOnOwnLine ? `\n${lineIndentAt(source, start)}` : "";
    edits.push({ start: end, end, text: rows.map((row) => gap + row).join("") });
  }
  const [dimension] = childrenNamed(root, "dimension");
  const range = dimension?.attributes.get("ref");
  const first = /^[A-Z]+\d+/.exec(range?.value ?? "")?.[0];
  if (range !== undefined && first !== undefined) {
    const end = `${columnLetters(Math.max(changes.width, 1) - 1)}${last.number + rows.length}`;
    edits.push({ start: range.start, end: range.end, text: `${first}:${end}` });
  }
  return applyEdits(source, edits);
}

const isChanged = ({ cells, removed, added }: GridChanges) =>
  cells.size > 0 || removed.size > 0 || added.length > 0;

function openXlsx(bytes: Uint8Array, options: OpenOptions) {
  const { files, sheets } = readWorkbook(bytes);
  return openTables(
    sheets.map(({ grid }) => grid),
    options,
    checkText,
    (changes) => {
      const encoder = new TextEncoder();
      const written = new Map(files);
      sheets.forEach((sheet, index) => {
        const own = changes[index];
        if (own === undefined || !isChanged(own)) return;
        written.set(sheet.path, encoder.encode(writeSheet(sheet, own)));
      });
      return packZip(written);
    },
  );
}

const SPREADSHEET = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELATIONS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml";
const TEXT_STYLE = "1";
const HEADER_STYLE = "2";

const STYLES = `<styleSheet xmlns="${SPREADSHEET}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" quotePrefix="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="49" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>`;

function newWorkbook(options: WriteOptions): Uint8Array {
  const header = newTableHeader(options).map((title, column) =>
    cellXml("", `${columnLetters(column)}1`, HEADER_STYLE, title),
  );
  const parts = {
    "[Content_Types].xml": `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${CONTENT_TYPE}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${CONTENT_TYPE}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${CONTENT_TYPE}.styles+xml"/></Types>`,
    "_rels/.rels": `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELATIONS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<workbook xmlns="${SPREADSHEET}" xmlns:r="${RELATIONS}"><sheets><sheet name="Translations" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELATIONS}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${RELATIONS}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": STYLES,
    "xl/worksheets/sheet1.xml": `<worksheet xmlns="${SPREADSHEET}"><dimension ref="A1:${columnLetters(header.length - 1)}1"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="${header.length}" width="40" style="${TEXT_STYLE}" customWidth="1"/></cols><sheetData><row r="1">${header.join("")}</row></sheetData></worksheet>`,
  };
  const encoder = new TextEncoder();
  const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  return packZip(
    new Map(Object.entries(parts).map(([path, xml]) => [path, encoder.encode(declaration + xml)])),
  );
}

const ZIP_START = [0x50, 0x4b];

export const xlsx = defineBinaryFormat({
  id: "xlsx",
  extension: "xlsx",
  multilingual: true,
  keepsContext: true,
  detect: (bytes) =>
    ZIP_START.every((byte, index) => bytes[index] === byte) &&
    unpackZip(bytes).has("xl/workbook.xml"),
  languages: (bytes) =>
    bytes.length === 0 ? [] : languagesOfTables(readWorkbook(bytes).sheets.map(({ grid }) => grid)),
  blank: newWorkbook,
  open: openXlsx,
});
