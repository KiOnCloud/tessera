export const TMX_TRANSLATIONS_PER_FILE = 10_000;
const TEXT_CHARACTERS = 10_000;
const MAX_DEPTH = 50;

export type TmxUnit = {
  source: string;
  sourceLang: string;
  translations: { lang: string; text: string }[];
};

export const TMX_SKIP_REASONS = [
  "no-source",
  "no-language",
  "empty",
  "repeated-language",
  "lost-placeholder",
  "too-long",
] as const;
export type TmxSkipReason = (typeof TMX_SKIP_REASONS)[number];

export type TmxFile = { units: TmxUnit[]; skipped: Partial<Record<TmxSkipReason, number>> };

export class TmxError extends Error {
  readonly line: number | null;

  constructor(message: string, line: number | null = null) {
    super(line === null ? message : `${message} (line ${line})`);
    this.name = "TmxError";
    this.line = line;
  }
}

const ENCODING_NAME = /^\s*<\?xml[^>]*\sencoding\s*=\s*["']([\w.:-]+)["']/;

function encodingOf(bytes: Uint8Array): string {
  const [first, second] = bytes;
  if ((first === 0xff && second === 0xfe) || (first === 0x3c && second === 0)) return "utf-16le";
  if ((first === 0xfe && second === 0xff) || (first === 0 && second === 0x3c)) return "utf-16be";
  const start = String.fromCharCode(...bytes.subarray(0, 200));
  const named = ENCODING_NAME.exec(start)?.[1]?.toLowerCase() ?? "utf-8";
  return named.startsWith("utf-16") ? "utf-8" : named;
}

export function decodeTmx(bytes: Uint8Array): string {
  const encoding = encodingOf(bytes);
  try {
    return new TextDecoder(encoding, { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    throw new TmxError(`This file cannot be read as ${encoding}. Save it as UTF-8 and try again.`);
  }
}

const NODE =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|(<!DOCTYPE[^>[]*(?:\[|>))|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|([^<]+)/y;
const ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const ENTITY = /&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);|&/gi;
const NAMED: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};
const LANGUAGE = /^[a-z]{2,3}(?:[-_][a-z0-9]{2,8}){0,4}$/i;

function decode(text: string, fail: (what: string) => never): string {
  return text.replace(/\r\n?/g, "\n").replace(ENTITY, (whole, body: string | undefined) => {
    if (body === undefined) return fail("An & is not written as &amp;");
    if (!body.startsWith("#"))
      return NAMED[body] ?? fail(`The file uses the unknown entity ${whole}`);
    const code = /^#x/i.test(body) ? Number.parseInt(body.slice(2), 16) : Number(body.slice(1));
    if (code === 0 || code > 0x10ffff) return fail(`${whole} is not a character`);
    return String.fromCodePoint(code);
  });
}

export function canonicalLanguage(written: string): string | null {
  const tag = written.trim();
  if (!LANGUAGE.test(tag)) return null;
  return tag
    .split(/[-_]/)
    .map((part, index) => {
      if (index === 0) return part.toLowerCase();
      if (part.length === 2) return part.toUpperCase();
      return part.length === 4
        ? `${part.slice(0, 1).toUpperCase()}${part.slice(1).toLowerCase()}`
        : part.toLowerCase();
    })
    .join("-");
}

type Segment = { text: string; problem: TmxSkipReason | null };

function segmentReader() {
  let text = "";
  let problem: TmxSkipReason | null = null;
  const open: { name: string; from: number }[] = [];
  return {
    enter: (name: string) => {
      open.push({ name, from: text.length });
    },
    leave: () => {
      const closed = open.pop();
      if (closed === undefined) return false;
      if (closed.name === "ph" && text.length === closed.from) problem ??= "lost-placeholder";
      return true;
    },
    add: (added: string) => {
      text += added;
      if (text.length > TEXT_CHARACTERS) problem = "too-long";
    },
    read: (): Segment => ({ text, problem }),
  };
}

type Variant = { lang: string | null; segment: Segment | null };

export function readTmx(content: string, sourceLang?: string): TmxFile {
  const text = content.replace(/^\ufeff/, "");
  const failAt =
    (position: number) =>
    (what: string): never => {
      throw new TmxError(what, text.slice(0, position).split("\n").length);
    };
  const wanted = sourceLang === undefined ? null : canonicalLanguage(sourceLang);
  const units: TmxUnit[] = [];
  const skipped: TmxFile["skipped"] = {};
  let seen = 0;
  const skip = (reason: TmxSkipReason, count = 1) => {
    skipped[reason] = (skipped[reason] ?? 0) + count;
  };

  const finish = (variants: readonly Variant[], declared: string | null) => {
    const from = wanted ?? declared;
    const source =
      from === null
        ? variants[0]
        : (variants.find(({ lang }) => lang === from) ??
          variants.find(({ lang }) => lang?.split("-")[0] === from.split("-")[0]));
    const others = variants.filter((variant) => variant !== source);
    const whole = Math.max(1, variants.length - 1);
    const origin = source?.segment ?? null;
    if (source === undefined || source.lang === null || origin === null || !origin.text.trim()) {
      skip("no-source", whole);
      return;
    }
    if (origin.problem !== null) {
      skip(origin.problem, whole);
      return;
    }
    const translations = new Map<string, string>();
    for (const { lang, segment } of others) {
      if (lang === null) skip("no-language");
      else if (segment === null || segment.text.trim() === "") skip("empty");
      else if (segment.problem !== null) skip(segment.problem);
      else if (lang === source.lang || translations.has(lang)) skip("repeated-language");
      else translations.set(lang, segment.text);
    }
    if (translations.size === 0) return;
    units.push({
      source: origin.text,
      sourceLang: from ?? source.lang,
      translations: [...translations].map(([lang, translated]) => ({ lang, text: translated })),
    });
  };

  const path: string[] = [];
  let headerLanguage: string | null = null;
  let unit: { variants: Variant[]; declared: string | null } | null = null;
  let variant: Variant | null = null;
  let segment: ReturnType<typeof segmentReader> | null = null;
  const addText = (added: () => string) => {
    if (segment !== null) segment.add(added());
  };

  const attributesOf = (written: string, fail: (what: string) => never) =>
    new Map(
      [...written.matchAll(ATTRIBUTE)].map(([, name = "", double, single]) => [
        name,
        decode(double ?? single ?? "", fail),
      ]),
    );
  const declaredLanguage = (written: string | undefined) =>
    written === undefined || written.trim() === "*all*" ? null : canonicalLanguage(written);

  const enter = (name: string, attributes: string, fail: (what: string) => never) => {
    if (path.length === 0 && name !== "tmx")
      fail("This is not a TMX file: it does not start with <tmx>");
    if (path.length >= MAX_DEPTH) fail("The elements are nested too deeply");
    path.push(name);
    if (segment !== null) {
      segment.enter(name);
      return;
    }
    if (name === "header") {
      headerLanguage = declaredLanguage(attributesOf(attributes, fail).get("srclang"));
    } else if (name === "tu") {
      if (unit !== null) fail("A <tu> stands inside another <tu>");
      const own = attributesOf(attributes, fail).get("srclang");
      unit = { variants: [], declared: own === undefined ? headerLanguage : declaredLanguage(own) };
    } else if (name === "tuv" && unit !== null) {
      const own = attributesOf(attributes, fail);
      variant = {
        lang: canonicalLanguage(own.get("xml:lang") ?? own.get("lang") ?? ""),
        segment: null,
      };
      if (unit.variants.length > 0) seen += 1;
      if (seen > TMX_TRANSLATIONS_PER_FILE) {
        throw new TmxError(
          `The file has more than ${TMX_TRANSLATIONS_PER_FILE.toLocaleString("en")} translations. Split it and import the parts one by one.`,
        );
      }
    } else if (name === "seg" && variant !== null) {
      segment = segmentReader();
    }
  };

  const leave = (name: string, fail: (what: string) => never) => {
    if (path.pop() !== name) fail(`</${name}> closes an element that is not open`);
    if (segment?.leave()) return;
    if (name === "seg" && segment !== null && variant !== null) {
      variant.segment = segment.read();
      segment = null;
    } else if (name === "tuv" && variant !== null && unit !== null) {
      unit.variants.push(variant);
      variant = null;
    } else if (name === "tu" && unit !== null) {
      finish(unit.variants, unit.declared);
      unit = null;
    }
  };

  let position = 0;
  while (position < text.length) {
    NODE.lastIndex = position;
    const fail = failAt(position);
    const node = NODE.exec(text) ?? fail("This is not valid XML");
    const [whole, cdata, doctype, closing, name, attributes = "", alone, characters] = node;
    position += whole.length;
    if (doctype?.endsWith("[")) {
      fail("The file defines its own document type, which is not read. Save it without one");
    } else if (name !== undefined) {
      if (closing === "/") leave(name, fail);
      else {
        enter(name, attributes, fail);
        if (alone === "/") leave(name, fail);
      }
    } else if (cdata !== undefined) {
      addText(() => cdata);
    } else if (characters !== undefined) {
      addText(() => decode(characters, fail));
      if (path.length === 0 && characters.trim() !== "") {
        fail("This is not a TMX file: it does not start with <tmx>");
      }
    }
  }
  if (path.length > 0) throw new TmxError(`The file ends before </${path.at(-1)}>`);
  if (text.trim() === "" || !/<tmx[\s>]/.test(text)) {
    throw new TmxError("This is not a TMX file: it has no <tmx> element");
  }
  return { units, skipped };
}

const UNWRITABLE = /[^\t\n\r\u{20}-\u{d7ff}\u{e000}-\u{fffd}\u{10000}-\u{10ffff}]/gu;

const escapeXml = (text: string) =>
  text
    .replace(UNWRITABLE, "\ufffd")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\r/g, "&#13;");

const variantXml = (lang: string, text: string) =>
  `      <tuv xml:lang="${escapeXml(lang)}"><seg>${escapeXml(text)}</seg></tuv>\n`;

export function writeTmx(units: readonly TmxUnit[], sourceLang: string): string {
  const body = units
    .map(
      (unit) =>
        `    <tu>\n${variantXml(unit.sourceLang, unit.source)}${unit.translations
          .map(({ lang, text }) => variantXml(lang, text))
          .join("")}    </tu>\n`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<tmx version="1.4">\n  <header creationtool="Tessera" creationtoolversion="1" segtype="block" o-tmf="Tessera" adminlang="en" srclang="${escapeXml(sourceLang)}" datatype="plaintext"/>\n  <body>\n${body}  </body>\n</tmx>\n`;
}
