import { isResourceFile, looksLikeCompose } from "./android";
import { defineTextFormat } from "./file-format";
import { printfPlurals } from "./printf-plurals";
import {
  NEW_RESOURCE_FILE,
  openResourceFile,
  RESOURCE_PLURALS,
  type ResourceDialect,
} from "./resource-file";
import { escapeUnits } from "./text-edits";
import { childElements, escapeXml, textContent } from "./xml";

const ESCAPE = /\\(?:u([0-9a-fA-F]{4})|([\\nt]))/g;

const compose: ResourceDialect = {
  name: "Compose Multiplatform",
  numberToken: "%1$d",
  resourceName: /^[\p{L}_][\p{L}\p{M}\p{N}_-]*$/u,
  readText: (_source, element) =>
    textContent(element).replace(ESCAPE, (_, hex: string | undefined, escaped: string) => {
      if (hex !== undefined) return String.fromCharCode(Number.parseInt(hex, 16));
      if (escaped === "n") return "\n";
      return escaped === "t" ? "\t" : "\\";
    }),
  writeText(text, prefersCdata) {
    const escaped = text
      .replaceAll("\\", "\\\\")
      .replaceAll("\n", "\\n")
      .replaceAll("\t", "\\t")
      .replace(/[\p{Cc}\p{Surrogate}\uFFFE\uFFFF]/gu, escapeUnits("\\u"));
    return prefersCdata && !escaped.includes("]]>")
      ? `<![CDATA[${escaped}]]>`
      : escapeXml(escaped, "\n");
  },
  lossOnChange: (element) =>
    childElements(element).length > 0 ? "loses its markup, which Compose does not show" : undefined,
  isReference: () => false,
  needsFormattedFalse: () => false,
};

export const composeXml = defineTextFormat({
  id: "compose-xml",
  extension: "xml",
  keepsContext: true,
  escapesSurrogates: true,
  detect: (source, filename) =>
    isResourceFile(source, filename) && looksLikeCompose(source, filename),
  blank: () => NEW_RESOURCE_FILE,
  open: (source, options) => openResourceFile(source, options, compose),
  plurals: printfPlurals(RESOURCE_PLURALS),
});
