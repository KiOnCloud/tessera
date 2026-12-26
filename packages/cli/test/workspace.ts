import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { run } from "../src/cli";
import { CONFIG_FILE, type Config, serializeConfig } from "../src/config";

export type Workspace = {
  cwd: string;
  write(path: string, text: string): Promise<void>;
  read(path: string): Promise<string | null>;
  configure(config: Partial<Config> & { url: string }): Promise<void>;
  tessera(
    args: string[],
    env?: Record<string, string | undefined>,
  ): Promise<{ code: number; out: string; err: string }>;
  remove(): Promise<void>;
};

export async function makeWorkspace(): Promise<Workspace> {
  const cwd = await mkdtemp(join(tmpdir(), "tessera-cli-"));
  const workspace: Workspace = {
    cwd,
    async write(path, text) {
      await mkdir(dirname(join(cwd, path)), { recursive: true });
      await writeFile(join(cwd, path), text);
    },
    read: (path) => readFile(join(cwd, path), "utf8").catch(() => null),
    configure: (config) =>
      workspace.write(
        CONFIG_FILE,
        serializeConfig({
          project: "demo",
          format: "json-flat",
          source: "locales/en.json",
          translations: "locales/{lang}.json",
          ...config,
        }),
      ),
    async tessera(args, env = {}) {
      const out: string[] = [];
      const err: string[] = [];
      const code = await run(args, {
        cwd,
        env,
        fetch,
        out: (line) => out.push(line),
        err: (line) => err.push(line),
      });
      return { code, out: out.join("\n"), err: err.join("\n") };
    },
    remove: () => rm(cwd, { recursive: true, force: true }),
  };
  return workspace;
}
