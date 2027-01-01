import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build, type Rolldown } from "vite";

const ENTRY = fileURLToPath(new URL("size-app.ts", import.meta.url));
const BUDGETS = { first: 8 * 1024, editing: 8 * 1024 };

const { output } = (await build({
  configFile: false,
  logLevel: "error",
  build: {
    write: false,
    minify: true,
    target: "es2022",
    modulePreload: false,
    rollupOptions: { input: ENTRY, external: ["react"], preserveEntrySignatures: "strict" },
  },
})) as Rolldown.RolldownOutput;

const chunks = output.filter((file): file is Rolldown.OutputChunk => file.type === "chunk");
const named = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
const first = new Set<string>();
const follow = (name: string) => {
  const chunk = named.get(name);
  if (chunk === undefined || first.has(name)) return;
  first.add(name);
  for (const next of chunk.imports) follow(next);
};
for (const { isEntry, fileName } of chunks) if (isEntry) follow(fileName);

const weigh = (isCounted: (name: string) => boolean) =>
  chunks
    .filter(({ fileName }) => isCounted(fileName))
    .reduce((total, { code }) => total + gzipSync(code, { level: 9 }).length, 0);
const sizes = {
  first: weigh((name) => first.has(name)),
  editing: weigh((name) => !first.has(name)),
};

for (const part of ["first", "editing"] as const) {
  const size = sizes[part];
  const budget = BUDGETS[part];
  console.info(`@tessera/react, ${part}: ${size} of ${budget} bytes, minified and gzipped`);
  if (size > 0 && size <= budget) continue;
  console.error(`FAIL the "${part}" part of @tessera/react weighs ${size} bytes`);
  console.error(
    size === 0
      ? "     fix: keep editing.ts behind import() in packages/react/src/hooks.ts, so that visitors do not load it"
      : "     fix: take code out of it, or move what few visitors need behind import(); raise the budget in packages/react/scripts/measure.ts only with a reason in the commit",
  );
  process.exitCode = 1;
}
