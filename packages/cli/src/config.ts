import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { FILE_FORMAT_IDS, type FileFormatId, isFileFormatId } from "@tessera/core/formats/types";
import { type Context, Failure } from "./context";

export const CONFIG_FILE = "tessera.config.json";
export const KEY_VARIABLE = "TESSERA_API_KEY";
export const LANG_SLOT = "{lang}";

export type Config = {
  url: string;
  project: string;
  format: FileFormatId;
  source: string;
  translations: string;
};

const FIELDS = ["url", "project", "format", "source", "translations"] as const;
const LANGUAGE_TAG = /^[A-Za-z0-9]{1,8}(?:-[A-Za-z0-9]{1,8})*$/;
const SECRET_FIELD = /key|token|secret/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textField(record: Record<string, unknown>, field: string): string {
  const value = record[field];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Failure(`${CONFIG_FILE}: "${field}" is required and must be text.`);
  }
  return value.trim();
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

export function checkPattern(pattern: string): string {
  if (!pattern.includes(LANG_SLOT)) {
    throw new Failure(
      `"translations" must contain ${LANG_SLOT} where the language goes, such as locales/${LANG_SLOT}.json. Got "${pattern}".`,
    );
  }
  return pattern;
}

export function checkFormat(value: string, where: string): FileFormatId {
  if (!isFileFormatId(value)) {
    throw new Failure(`${where} must be one of: ${FILE_FORMAT_IDS.join(", ")}. Got "${value}".`);
  }
  return value;
}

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
  for (const field of Object.keys(parsed)) {
    if (FIELDS.some((known) => known === field)) continue;
    throw new Failure(
      SECRET_FIELD.test(field)
        ? `${CONFIG_FILE}: remove "${field}". The API key is read from the ${KEY_VARIABLE} environment variable, so it never ends up in the repository.`
        : `${CONFIG_FILE}: "${field}" is not a known setting. The settings are: ${FIELDS.join(", ")}.`,
    );
  }
  return {
    url: checkUrl(textField(parsed, "url"), `${CONFIG_FILE}: "url"`),
    project: textField(parsed, "project"),
    format: checkFormat(textField(parsed, "format"), `${CONFIG_FILE}: "format"`),
    source: textField(parsed, "source"),
    translations: checkPattern(textField(parsed, "translations")),
  };
}

export function serializeConfig(config: Config): string {
  const { url, project, format, source, translations } = config;
  return `${JSON.stringify({ url, project, format, source, translations }, null, 2)}\n`;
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

export function translationPath(pattern: string, lang: string): string {
  if (!LANGUAGE_TAG.test(lang)) {
    throw new Failure(`The server named a language that is not a language tag: "${lang}".`);
  }
  return pattern.replaceAll(LANG_SLOT, lang);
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
