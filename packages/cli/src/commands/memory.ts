import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, resolve } from "node:path";
import { decodeTmx, TmxError } from "@tessera/core/memory/tmx";
import type { Client } from "../client";
import { type Context, Failure } from "../context";

const plural = (count: number) => `${count} ${count === 1 ? "translation" : "translations"}`;

function decode(file: string, bytes: Uint8Array): string {
  try {
    return decodeTmx(bytes);
  } catch (error) {
    if (error instanceof TmxError) throw new Failure(`${file}: ${error.message}`);
    throw error;
  }
}

export async function importMemory(
  context: Context,
  client: Client,
  file: string,
): Promise<number> {
  const bytes = await readFile(resolve(context.cwd, file)).catch(() => {
    throw new Failure(`The file ${file} does not exist.`);
  });
  const { saved, skipped } = await client.importMemory({
    filename: basename(file),
    text: decode(file, bytes),
  });
  context.out(`Added ${plural(saved)} of ${file} to the memory.`);
  const left = Object.entries(skipped);
  if (left.length > 0) {
    context.out(`Left out: ${left.map(([reason, count]) => `${count} ${reason}`).join(", ")}.`);
  }
  return 0;
}

const partPath = (out: string, part: number) => {
  const extension = extname(out);
  return part === 1 ? out : `${out.slice(0, out.length - extension.length)}-${part}${extension}`;
};

export async function exportMemory(
  context: Context,
  client: Client,
  options: { out: string },
): Promise<number> {
  await mkdir(dirname(resolve(context.cwd, options.out)), { recursive: true });
  let parts = 1;
  for (let part = 1; part <= parts; part += 1) {
    const file = await client.exportMemory(part);
    parts = file.parts;
    const path = partPath(options.out, part);
    await writeFile(resolve(context.cwd, path), file.text);
    context.out(`Wrote ${path}.`);
  }
  return 0;
}
