import { access, readFile, writeFile } from "node:fs/promises";
import { posix, resolve } from "node:path";
import { detectFileFormat } from "@tessera/core/formats/detect";
import { translationsBeside } from "@tessera/core/formats/file-names";
import { FORMAT_IDS } from "@tessera/core/formats/types";
import { DEFAULT_NAMESPACE } from "@tessera/core/namespaces";
import {
  CONFIG_FILE,
  checkFormat,
  checkPattern,
  checkUrl,
  KEY_VARIABLE,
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

async function formatOf(context: Context, source: string, given: string | undefined) {
  if (given !== undefined) return checkFormat(given, "--format");
  const data = await readFile(resolve(context.cwd, source)).catch(() => null);
  if (data === null) {
    throw new UsageError(
      `${source} does not exist yet, so its format cannot be read from it. Pass --format with one of: ${FORMAT_IDS.join(", ")}.`,
    );
  }
  const detected = detectFileFormat(data, posix.basename(source));
  if (detected === null) {
    throw new Failure(
      `${source} is not a file Tessera can read. Pass --format to say what it is: ${FORMAT_IDS.join(", ")}.`,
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
    slashes(options.translations?.trim() || translationsBeside(source, format)),
    format,
  );
  const file = { namespace: DEFAULT_NAMESPACE, format, source, translations };
  await writeFile(target, serializeConfig({ url, project, files: [file] }));
  context.out(`Wrote ${CONFIG_FILE} for project ${project} on ${url}.`);
  context.out(`  source file     ${source} (${format})`);
  context.out(`  translations    ${translations}`);
  context.out(`Next: set ${KEY_VARIABLE} to an API key from the project's Settings,`);
  context.out("then run tessera push --dry-run to see what a push would change.");
  return 0;
}
