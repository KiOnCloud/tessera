import { hasMarkers, needsFormattedFalse, readAndroidText, writeAndroidText } from "./android-text";
import { defineTextFormat, hasExtension } from "./file-format";
import { printfPlurals } from "./printf-plurals";
import {
  NEW_RESOURCE_FILE,
  openResourceFile,
  RESOURCE_PLURALS,
  type ResourceDialect,
} from "./resource-file";
import { childElements, readXml, type XmlElement } from "./xml";

const REFERENCE =
  /^\s*(?:@(?:null|empty)|@[+*]?(?:[\w.]+:)?[a-z]+\/[\w.$-]+|\?(?:[\w.]+:)?(?:attr\/)?[\w.-]+)\s*$/;

const android: ResourceDialect = {
  name: "Android",
  numberToken: "%d",
  resourceName: /^[\p{L}_][\p{L}\p{M}\p{N}_.-]*$/u,
  readText: readAndroidText,
  writeText: writeAndroidText,
  lossOnChange: (element) =>
    hasMarkers(element) ? "loses its <xliff:g> marks, which only inform translators" : undefined,
  isReference: (source, element) =>
    childElements(element).length === 0 &&
    REFERENCE.test(source.slice(element.contentStart, element.contentEnd)),
  needsFormattedFalse,
};

const hasUnescapedApostrophe = (source: string, element: XmlElement): boolean =>
  childElements(element).some((child) => {
    if (child.name !== "string" && child.name !== "item") {
      return hasUnescapedApostrophe(source, child);
    }
    const raw = source.slice(child.contentStart, child.contentEnd).replace(/<[^>]*>/g, "");
    return /(?<!\\)'/.test(raw.replace(/"[^"]*"/g, ""));
  });

export function looksLikeCompose(source: string, filename: string): boolean {
  return (
    /(?:^|[/\\])composeResources[/\\]/.test(filename) ||
    hasUnescapedApostrophe(source, readXml(source))
  );
}

export const isResourceFile = (source: string, filename: string) =>
  (hasExtension(filename, "xml") || /<resources[\s>]/.test(source)) &&
  readXml(source).name === "resources";

export const androidXml = defineTextFormat({
  id: "android-xml",
  extension: "xml",
  keepsContext: true,
  escapesSurrogates: true,
  detect: (source, filename) =>
    isResourceFile(source, filename) && !looksLikeCompose(source, filename),
  blank: () => NEW_RESOURCE_FILE,
  open: (source, options) => openResourceFile(source, options, android),
  plurals: printfPlurals(RESOURCE_PLURALS),
});
