import { setTimeout as sleep } from "node:timers/promises";
import { run } from "./cli";

process.exitCode = await run(process.argv.slice(2), {
  cwd: process.cwd(),
  env: process.env,
  fetch,
  sleep: (milliseconds) => sleep(milliseconds),
  out: (line) => console.log(line),
  err: (line) => console.error(line),
});
