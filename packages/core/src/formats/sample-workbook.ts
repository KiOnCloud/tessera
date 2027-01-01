import { packZip } from "./zip";

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELATIONS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

export const SAMPLE_SHEET = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${MAIN}"><dimension ref="A1:D5"/><sheetData><row r="1" spans="1:4"><c r="A1" s="3" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row><row r="2" spans="1:4"><c r="A2" t="s"><v>4</v></c><c r="B2" t="s"><v>5</v></c><c r="C2" t="s"><v>6</v></c><c r="D2" s="4" t="inlineStr"><is><t>Thanh toán</t></is></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>count.max</t></is></c><c r="C3"><v>42</v></c></row><row r="4"><c r="A4" t="inlineStr"><is><t>total</t></is></c><c r="C4" t="str"><f>C2&amp;"!"</f><v>Checkout!</v></c><c r="D4" t="e"><f>NOPE()</f><v>#NAME?</v></c></row></sheetData></worksheet>`;

const SHARED = `<sst xmlns="${MAIN}"><si><t>key</t></si><si><t>Description</t></si><si><t>en</t></si><si><t>Vietnamese (vi)</t></si><si><t>checkout.title</t></si><si><t>Shown in the tab</t></si><si><r><t>Check</t></r><r><rPr><b/></rPr><t>out</t></r></si></sst>`;

const PARTS: Record<string, string> = {
  "[Content_Types].xml": "<Types/>",
  "xl/workbook.xml": `<workbook xmlns="${MAIN}" xmlns:r="${RELATIONS}"><sheets><sheet name="About" sheetId="1" r:id="rId1"/><sheet name="Texts" sheetId="2" r:id="rId2"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Type="${RELATIONS}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${RELATIONS}/worksheet" Target="/xl/worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${RELATIONS}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
  "xl/sharedStrings.xml": SHARED,
  "xl/worksheets/sheet1.xml": `<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Read me first</t></is></c></row></sheetData></worksheet>`,
  "xl/worksheets/sheet2.xml": SAMPLE_SHEET,
};

export function workbookOf(changes: Record<string, string> = {}): Uint8Array {
  const encoder = new TextEncoder();
  const parts = Object.entries({ ...PARTS, ...changes });
  return packZip(new Map(parts.map(([path, xml]) => [path, encoder.encode(xml)])));
}

export const sampleWorkbook = () => workbookOf();
