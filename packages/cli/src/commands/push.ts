import { readFile } from "node:fs/promises";
import { posix, resolve } from "node:path";
import type { Sample, SourcePreview } from "@tessera/core/api";
import { adapterFor } from "@tessera/core/formats/detect";
import { type Entry, FormatError } from "@tessera/core/formats/types";
import type { Client } from "../client";
import type { Config } from "../config";
import { type Context, Failure } from "../context";
import { sourceWarnings } from "../source-warnings";

export type PushOptions = { dryRun: boolean; deleteRemoved: boolean };

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function parseSource(config: Config, text: string): Entry[] {
  try {
    return adapterFor(config.format).parse(text).entries;
  } catch (error) {
    if (error instanceof FormatError) throw new Failure(`${config.source}: ${error.message}`);
    throw error;
  }
}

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
  config: Config,
  preview: SourcePreview,
  options: PushOptions,
) {
  context.out(`Dry run: nothing was written to ${config.project}.`);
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

export async function push(
  context: Context,
  config: Config,
  client: Client,
  options: PushOptions,
): Promise<number> {
  const text = await readFile(resolve(context.cwd, config.source), "utf8").catch(() => {
    throw new Failure(
      `The source file ${config.source} does not exist. Check "source" in tessera.config.json.`,
    );
  });
  for (const warning of sourceWarnings(parseSource(config, text))) {
    context.err(`warning: ${warning}`);
  }
  const answer = await client.importFile(
    {
      kind: "source",
      filename: posix.basename(config.source),
      text,
      format: config.format,
      deleteRemoved: options.deleteRemoved,
    },
    { dryRun: options.dryRun },
  );
  if (answer.dryRun) {
    if (answer.preview.kind !== "source")
      throw new Failure("The server answered for another kind of file.");
    showPreview(context, config, answer.preview, options);
    return 0;
  }
  if (answer.result.kind !== "source")
    throw new Failure("The server answered for another kind of file.");
  const { added, changed, deleted, sentBackToReview, filledFromMemory } = answer.result;
  context.out(
    `Pushed ${config.source} to ${config.project}: ${added} added, ${changed} changed, ${deleted} deleted.`,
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
  return 0;
}
