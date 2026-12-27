import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { Client } from "../client";
import { type Config, translationPath } from "../config";
import type { Context } from "../context";

export type PullOptions = { approvedOnly: boolean };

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
  let written = 0;
  for (const lang of project.languages) {
    const path = translationPath(config.translations, lang);
    const target = resolve(context.cwd, path);
    const text = await client.exportLanguage(lang, options);
    const current = await readFile(target, "utf8").catch(() => null);
    if (current === text) {
      context.out(`unchanged  ${path}`);
      continue;
    }
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, text);
    written += 1;
    context.out(`${current === null ? "created  " : "updated  "}  ${path}`);
  }
  const what = options.approvedOnly ? "approved translations" : "translations";
  context.out(
    `Pulled ${what} of ${project.languages.length} ${project.languages.length === 1 ? "language" : "languages"} from ${project.slug}: ${written} ${written === 1 ? "file" : "files"} changed.`,
  );
  return 0;
}
