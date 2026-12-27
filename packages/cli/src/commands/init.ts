import { access, readFile, writeFile } from "node:fs/promises";
import { posix, resolve } from "node:path";
import { detectFormat } from "@tessera/core/formats/detect";
import {
  CONFIG_FILE,
  type Config,
  checkFormat,
  checkPattern,
  checkUrl,
  KEY_VARIABLE,
  LANG_SLOT,
  serializeConfig,
} from "../config";
import { type Context, Failure, UsageError } from "../context";

export type InitOptions = {
  url?: string;
  project?: string;
  source?: string;
  translations?: string;
  format?: string;
  force: boolean;
};

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

const slashes = (path: string) => path.replaceAll("\\", "/");

function required(value: string | undefined, flag: string, example: string): string {
  if (value === undefined || value.trim() === "") {
    throw new UsageError(`tessera init needs --${flag}, for example --${flag} ${example}.`);
  }
  return value.trim();
}

function defaultPattern(source: string, format: Config["format"]): string {
  const directory = posix.dirname(source);
  const file =
    format === "arb" ? `app_${LANG_SLOT}.arb` : `${LANG_SLOT}${posix.extname(source) || ".json"}`;
  return directory === "." ? file : `${directory}/${file}`;
}

async function formatOf(context: Context, source: string, given: string | undefined) {
  if (given !== undefined) return checkFormat(given, "--format");
  const text = await readFile(resolve(context.cwd, source), "utf8").catch(() => null);
  if (text === null) {
    throw new UsageError(
      `${source} does not exist yet, so its format cannot be read from it. Pass --format json-flat, json-nested or arb.`,
    );
  }
  const detected = detectFormat(text, posix.basename(source));
  if (detected === null) {
    throw new Failure(
      `${source} is not a file Tessera can read. It must be JSON with text values, nested JSON, or ARB.`,
    );
  }
  return detected;
}

export async function init(context: Context, options: InitOptions): Promise<number> {
  const target = resolve(context.cwd, CONFIG_FILE);
  if (!options.force && (await exists(target))) {
    throw new Failure(
      `${CONFIG_FILE} already exists. Edit it, or pass --force to write a new one.`,
    );
  }
  const url = checkUrl(required(options.url, "url", "https://tessera.example.com"), "--url");
  const project = required(options.project, "project", "my-app");
  const source = slashes(required(options.source, "source", "locales/en.json"));
  const format = await formatOf(context, source, options.format);
  const translations = checkPattern(
    slashes(options.translations?.trim() || defaultPattern(source, format)),
  );
  await writeFile(target, serializeConfig({ url, project, format, source, translations }));
  context.out(`Wrote ${CONFIG_FILE} for project ${project} on ${url}.`);
  context.out(`  source file     ${source} (${format})`);
  context.out(`  translations    ${translations}`);
  context.out(`Next: set ${KEY_VARIABLE} to an API key from the project's Settings,`);
  context.out("then run tessera push --dry-run to see what a push would change.");
  return 0;
}
