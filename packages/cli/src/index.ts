import { run } from "./cli";

process.exitCode = await run(process.argv.slice(2), {
  cwd: process.cwd(),
  env: process.env,
  fetch,
  out: (line) => console.log(line),
  err: (line) => console.error(line),
});
