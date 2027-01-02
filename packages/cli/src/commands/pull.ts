import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  type Entry,
  type FileData,
  FormatError,
  isFileFormatId,
} from "@tessera/core/formats/types";
import {
  type FileLoss,
  type FileOfLanguages,
  writeLanguages,
} from "@tessera/core/formats/write-languages";
import type { Client } from "../client";
import { type Config, type FileConfig, translationPath } from "../config";
import { type Context, Failure } from "../context";

export type PullOptions = { approvedOnly: boolean };

const bytesOf = (data: FileData) =>
  typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);

function languagesByPath(file: FileConfig, languages: readonly string[]): Map<string, string[]> {
  const byPath = new Map<string, string[]>();
  for (const lang of languages) {
    const path = translationPath(file, lang);
    byPath.set(path, [...(byPath.get(path) ?? []), lang]);
  }
  return byPath;
}

async function updatedFile(
  client: Client,
  file: FileConfig,
  sourceLang: string,
  sourceTexts: () => Promise<readonly Entry[]>,
  { path, languages, current }: { path: string; languages: string[]; current: Buffer | null },
  options: PullOptions,
): Promise<FileOfLanguages> {
  const { format, namespace } = file;
  const [lang] = languages;
  if (isFileFormatId(format) && lang !== undefined) {
    return {
      data: await client.exportLanguage(lang, { ...options, format, namespace }),
      losses: [],
    };
  }
  const source = await sourceTexts();
  const texts = [];
  for (const each of languages) {
    texts.push({ lang: each, entries: await client.entries(each, { ...options, namespace }) });
  }
  try {
    return writeLanguages(format, current, { sourceLang, source, languages: texts });
  } catch (error) {
    if (error instanceof FormatError) throw new Failure(`${path}: ${error.message}`);
    throw error;
  }
}

function warnOf(context: Context, path: string, losses: readonly FileLoss[]): void {
  for (const { lang, name, reason } of losses) {
    context.err(`warning: ${path}: ${name} (${lang}) ${reason}`);
  }
}

export async function pull(
  context: Context,
  config: Config,
  client: Client,
  options: PullOptions,
): Promise<number> {
  const { project } = await client.status();
  if (project.languages.length === 0) {
    context.out(`${project.name} has no target languages yet, so there is nothing to pull.`);
    return 0;
  }
  let changed = 0;
  for (const file of config.files) {
    let source: Promise<readonly Entry[]> | undefined;
    const sourceTexts = () => {
      source ??= client.entries(project.sourceLang, {
        approvedOnly: false,
        namespace: file.namespace,
      });
      return source;
    };
    for (const [path, languages] of languagesByPath(file, project.languages)) {
      const target = resolve(context.cwd, path);
      const current = await readFile(target).catch(() => null);
      const place = { path, languages, current };
      const { data, losses } = await updatedFile(
        client,
        file,
        project.sourceLang,
        sourceTexts,
        place,
        options,
      );
      warnOf(context, path, losses);
      const bytes = bytesOf(data);
      if (current?.equals(bytes)) {
        context.out(`unchanged  ${path}`);
        continue;
      }
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, bytes);
      changed += 1;
      context.out(`${current === null ? "created  " : "updated  "}  ${path}`);
    }
  }
  const what = options.approvedOnly ? "approved translations" : "translations";
  context.out(
    `Pulled ${what} of ${project.languages.length} ${project.languages.length === 1 ? "language" : "languages"} from ${project.slug}: ${changed} ${changed === 1 ? "file" : "files"} changed.`,
  );
  return 0;
}
