import { homedir, hostname } from "node:os";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { run } from "./cli";

process.exitCode = await run(process.argv.slice(2), {
  cwd: process.cwd(),
  home: homedir(),
  machine: hostname(),
  input: {
    [Symbol.asyncIterator]: () =>
      createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY })[
        Symbol.asyncIterator
      ](),
  },
  env: process.env,
  fetch,
  sleep: (milliseconds) => sleep(milliseconds),
  out: (line) => console.log(line),
  err: (line) => console.error(line),
});
