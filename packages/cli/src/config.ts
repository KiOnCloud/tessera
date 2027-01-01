import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileAdapterFor } from "@tessera/core/formats/file-adapters";
import { LANG_SLOT, languageInPath } from "@tessera/core/formats/file-names";
import { FORMAT_IDS, type FormatId, isFormatId } from "@tessera/core/formats/types";
import { DEFAULT_NAMESPACE, isNamespace, NAMESPACE_RULE } from "@tessera/core/namespaces";
import { type Context, Failure } from "./context";

export const CONFIG_FILE = "tessera.config.json";
export const KEY_VARIABLE = "TESSERA_API_KEY";

export type FileConfig = {
  namespace: string;
  format: FormatId;
  source: string;
  translations: string;
};

export type Config = { url: string; project: string; files: FileConfig[] };

const FIELDS = ["url", "project", "format", "source", "translations", "files"] as const;
const FILE_FIELDS = ["namespace", "format", "source", "translations"] as const;
const LANGUAGE_TAG = /^[A-Za-z0-9]{1,8}(?:-[A-Za-z0-9]{1,8})*$/;
const SECRET_FIELD = /key|token|secret/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textField(record: Record<string, unknown>, field: string, where: string): string {
  const value = record[field];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Failure(`${where}: "${field}" is required and must be text.`);
  }
  return value.trim();
}

function checkFields(
  record: Record<string, unknown>,
  known: readonly string[],
  where: string,
): void {
  for (const field of Object.keys(record)) {
    if (known.includes(field)) continue;
    throw new Failure(
      SECRET_FIELD.test(field)
        ? `${where}: remove "${field}". The API key is read from the ${KEY_VARIABLE} environment variable, so it never ends up in the repository.`
        : `${where}: "${field}" is not a known setting. The settings are: ${known.join(", ")}.`,
    );
  }
}

export function checkUrl(value: string, where: string): string {
  const parsed = URL.canParse(value) ? new URL(value) : null;
  if (parsed === null || (parsed.protocol !== "https:" && parsed.protocol !== "http:")) {
    throw new Failure(
      `${where} must be the address of a Tessera server, such as https://tessera.example.com. Got "${value}".`,
    );
  }
  return value.replace(/\/+$/, "");
}

export function checkPattern(pattern: string, format: FormatId): string {
  if (!pattern.includes(LANG_SLOT) && !fileAdapterFor(format).multilingual) {
    throw new Failure(
      `"translations" must contain ${LANG_SLOT} where the language goes, such as locales/${LANG_SLOT}.json. Got "${pattern}".`,
    );
  }
  return pattern;
}

export function checkFormat(value: string, where: string): FormatId {
  if (!isFormatId(value)) {
    throw new Failure(`${where} must be one of: ${FORMAT_IDS.join(", ")}. Got "${value}".`);
  }
  return value;
}

function checkNamespace(value: string, where: string): string {
  if (!isNamespace(value)) throw new Failure(`${where}: ${NAMESPACE_RULE} Got "${value}".`);
  return value;
}

function parseFile(
  record: Record<string, unknown>,
  where: string,
  common: Record<string, unknown>,
): FileConfig {
  const given = { ...common, ...record };
  const format = checkFormat(textField(given, "format", where), `${where}: "format"`);
  const source = textField(given, "source", where);
  const holdsAll = fileAdapterFor(format).multilingual && given.translations === undefined;
  return {
    namespace:
      given.namespace === undefined
        ? DEFAULT_NAMESPACE
        : checkNamespace(textField(given, "namespace", where), `${where}: "namespace"`),
    format,
    source,
    translations: holdsAll ? source : checkPattern(textField(given, "translations", where), format),
  };
}

function parseFiles(parsed: Record<string, unknown>): FileConfig[] {
  if (parsed.files === undefined) return [parseFile(pick(parsed), CONFIG_FILE, {})];
  const { files, format } = parsed;
  if (parsed.source !== undefined || parsed.translations !== undefined) {
    throw new Failure(
      `${CONFIG_FILE}: give "source" and "translations" in each entry of "files", not beside it.`,
    );
  }
  if (!Array.isArray(files) || files.length === 0) {
    throw new Failure(`${CONFIG_FILE}: "files" must be a list with at least one file.`);
  }
  const list = files.map((file: unknown, at) => {
    const where = `${CONFIG_FILE}: files[${at}]`;
    if (!isRecord(file)) throw new Failure(`${where} must be an object.`);
    checkFields(file, FILE_FIELDS, where);
    return parseFile(file, where, format === undefined ? {} : { format });
  });
  const sharedNamespace = repeatedIn(list.map((file) => file.namespace));
  if (sharedNamespace !== undefined) {
    throw new Failure(
      `${CONFIG_FILE}: two files have the namespace "${sharedNamespace}". Give each its own "namespace".`,
    );
  }
  const sharedPath = repeatedIn(list.map((file) => file.translations));
  if (sharedPath !== undefined) {
    throw new Failure(
      `${CONFIG_FILE}: two files write their translations to ${sharedPath}, so one would overwrite the other.`,
    );
  }
  return list;
}

const repeatedIn = (values: readonly string[]) =>
  values.find((value, at) => values.indexOf(value) !== at);

const pick = ({ format, source, translations }: Record<string, unknown>) => ({
  ...(format === undefined ? {} : { format }),
  ...(source === undefined ? {} : { source }),
  ...(translations === undefined ? {} : { translations }),
});

export function parseConfig(text: string): Config {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Failure(
      `${CONFIG_FILE} is not valid JSON. Fix it, or delete it and run tessera init.`,
    );
  }
  if (!isRecord(parsed)) {
    throw new Failure(`${CONFIG_FILE} must hold one JSON object. Run tessera init to write one.`);
  }
  checkFields(parsed, FIELDS, CONFIG_FILE);
  return {
    url: checkUrl(textField(parsed, "url", CONFIG_FILE), `${CONFIG_FILE}: "url"`),
    project: textField(parsed, "project", CONFIG_FILE),
    files: parseFiles(parsed),
  };
}

export function serializeConfig({ url, project, files }: Config): string {
  const [only] = files;
  const settings =
    files.length === 1 && only?.namespace === DEFAULT_NAMESPACE
      ? { url, project, ...pick(only) }
      : { url, project, files };
  return `${JSON.stringify(settings, null, 2)}\n`;
}

export async function readConfig(context: Context): Promise<Config> {
  let text: string;
  try {
    text = await readFile(resolve(context.cwd, CONFIG_FILE), "utf8");
  } catch {
    throw new Failure(
      `There is no ${CONFIG_FILE} in this directory. Run tessera init, or change to the directory that has it.`,
    );
  }
  return parseConfig(text);
}

export function translationPath({ translations, format }: FileConfig, lang: string): string {
  if (!LANGUAGE_TAG.test(lang)) {
    throw new Failure(`The server named a language that is not a language tag: "${lang}".`);
  }
  return translations.replaceAll(LANG_SLOT, languageInPath(format, lang));
}

export function requireKey(context: Context): string {
  const key = context.env[KEY_VARIABLE]?.trim();
  if (key === undefined || key === "") {
    throw new Failure(
      `Set ${KEY_VARIABLE} to an API key of the project. Create one in the project's Settings, under API keys.`,
    );
  }
  return key;
}
