import { execFile, spawn } from "node:child_process";
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const PACKAGE = fileURLToPath(new URL("../../../packages/react", import.meta.url));
const PASSED_ON = ["content-type", "etag", "access-control-allow-origin", "cache-control"];
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

async function listening(server: Server, port: number): Promise<() => Promise<void>> {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, resolve);
  });
  return () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
}

export const servePage = (port: number, html: string) =>
  listening(
    createServer((_, response) => {
      response.setHeader("content-type", "text/html; charset=utf-8");
      response.end(html);
    }),
    port,
  );

export const passOn = (port: number, to: string) =>
  listening(
    createServer(async ({ url = "/", headers }, response) => {
      const answer = await fetch(new URL(url, to), {
        headers: { "if-none-match": headers["if-none-match"] ?? "" },
      });
      for (const name of PASSED_ON) {
        const value = answer.headers.get(name);
        if (value !== null) response.setHeader(name, value);
      }
      response.writeHead(answer.status);
      response.end(Buffer.from(await answer.arrayBuffer()));
    }),
    port,
  );

export async function startNextApp(
  port: number,
  settings: { TESSERA_ADDRESS: string; TESSERA_URL: string },
): Promise<() => Promise<void>> {
  const folder = await mkdtemp(join(tmpdir(), "tessera-next-"));
  const env = Object.assign({ NEXT_TELEMETRY_DISABLED: "1" }, process.env, settings);
  const inFolder = { cwd: folder, env };
  await cp(join(PACKAGE, "examples/next-app"), folder, { recursive: true });
  await run(npm, ["pack", "--pack-destination", folder], { cwd: PACKAGE });
  const tarball = (await readdir(folder)).find((name) => name.endsWith(".tgz"));
  const manifest = join(folder, "package.json");
  const text = await readFile(manifest, "utf8");
  await writeFile(manifest, text.replace('"latest"', `"file:./${tarball}"`));
  await run(npm, ["install", "--no-audit", "--no-fund"], inFolder);
  await run(npm, ["run", "build"], { ...inFolder, maxBuffer: 16 * 1024 * 1024 });

  const next = join(folder, "node_modules/next/dist/bin/next");
  const app = spawn(process.execPath, [next, "start", "--port", String(port)], {
    ...inFolder,
    stdio: "ignore",
  });
  const ended = new Promise<void>((resolve) => app.once("exit", () => resolve()));
  return async () => {
    app.kill();
    await ended;
    await rm(folder, { recursive: true, force: true });
  };
}
