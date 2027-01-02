import { readFile } from "node:fs/promises";
import { posix, resolve } from "node:path";
import type { Sample, SourcePreview } from "@tessera/core/api";
import { fileAdapterFor } from "@tessera/core/formats/file-adapters";
import { bodyOfFile } from "@tessera/core/formats/file-body";
import { type FileContents, FormatError } from "@tessera/core/formats/types";
import { DEFAULT_NAMESPACE } from "@tessera/core/namespaces";
import type { Client } from "../client";
import type { Config, FileConfig } from "../config";
import { type Context, Failure } from "../context";
import { sourceWarnings } from "../source-warnings";

export type PushOptions = { dryRun: boolean; deleteRemoved: boolean };

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const GUESSED_SOURCE_LANGUAGE = "en";

function readSource({ format, source }: FileConfig, data: Uint8Array): FileContents {
  const adapter = fileAdapterFor(format);
  try {
    const [lang = GUESSED_SOURCE_LANGUAGE] = adapter.languages(data);
    return adapter.read(data, { lang, sourceLang: lang });
  } catch (error) {
    if (error instanceof FormatError) throw new Failure(`${source}: ${error.message}`);
    throw error;
  }
}

const placeIn = (config: Config, { namespace }: FileConfig) =>
  namespace === DEFAULT_NAMESPACE ? config.project : `${config.project} (${namespace})`;

function list(context: Context, title: string, mark: string, sample: Sample<string>): void {
  if (sample.total === 0) return;
  context.out(`${title} (${sample.total}):`);
  for (const name of sample.items) context.out(`  ${mark} ${name}`);
  if (sample.total > sample.items.length) {
    context.out(`  … and ${sample.total - sample.items.length} more`);
  }
}

function showPreview(
  context: Context,
  place: string,
  preview: SourcePreview,
  options: PushOptions,
) {
  context.out(`Dry run: nothing was written to ${place}.`);
  list(context, "New keys", "+", preview.added);
  list(context, "Changed source text", "~", {
    total: preview.changed.total,
    items: preview.changed.items.map((change) => change.name),
  });
  list(
    context,
    options.deleteRemoved ? "Keys that would be deleted" : "Keys no longer in the file",
    "-",
    preview.removed,
  );
  if (preview.removed.total > 0 && !options.deleteRemoved) {
    context.out("  They stay in the project. Pass --delete-removed to delete them.");
  }
  if (preview.contextChanged > 0) {
    context.out(`${plural(preview.contextChanged, "key has", "keys have")} a new description.`);
  }
  context.out(`${plural(preview.unchanged, "key is", "keys are")} unchanged.`);
}

async function pushFile(
  context: Context,
  config: Config,
  file: FileConfig,
  client: Client,
  options: PushOptions,
): Promise<void> {
  const data = await readFile(resolve(context.cwd, file.source)).catch(() => {
    throw new Failure(
      `The source file ${file.source} does not exist. Check "source" in tessera.config.json.`,
    );
  });
  const { entries, losses } = readSource(file, data);
  for (const warning of sourceWarnings(entries)) context.err(`warning: ${warning}`);
  for (const { name, reason } of losses) context.err(`warning: ${name}: ${reason}`);

  const place = placeIn(config, file);
  const answer = await client.importFile(
    {
      kind: "source",
      filename: posix.basename(file.source),
      ...bodyOfFile(data),
      format: file.format,
      namespace: file.namespace,
      deleteRemoved: options.deleteRemoved,
    },
    { dryRun: options.dryRun },
  );
  if (answer.dryRun) {
    if (answer.preview.kind !== "source")
      throw new Failure("The server answered for another kind of file.");
    showPreview(context, place, answer.preview, options);
    return;
  }
  if (answer.result.kind !== "source")
    throw new Failure("The server answered for another kind of file.");
  const { added, changed, deleted, sentBackToReview, filledFromMemory } = answer.result;
  context.out(
    `Pushed ${file.source} to ${place}: ${added} added, ${changed} changed, ${deleted} deleted.`,
  );
  if (sentBackToReview > 0) {
    context.out(
      `${plural(sentBackToReview, "translation was", "translations were")} sent back to review because the source text changed.`,
    );
  }
  if ((filledFromMemory ?? 0) > 0) {
    context.out(
      `${plural(filledFromMemory, "missing translation was", "missing translations were")} filled from memory and wait for review.`,
    );
  }
}

export async function push(
  context: Context,
  config: Config,
  client: Client,
  options: PushOptions,
): Promise<number> {
  for (const file of config.files) await pushFile(context, config, file, client, options);
  return 0;
}
