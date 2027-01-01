import { parseArgs } from "node:util";
import { FORMAT_IDS } from "@tessera/core/formats/types";
import { createClient } from "./client";
import { check, failOnOf } from "./commands/check";
import { addComment, answerThread, listComments, openThread } from "./commands/comments";
import { init } from "./commands/init";
import { exportMemory, importMemory } from "./commands/memory";
import { pull } from "./commands/pull";
import { push } from "./commands/push";
import { status } from "./commands/status";
import { checkUrl, readConfig, requireKey } from "./config";
import { type Context, Failure, UsageError } from "./context";

const WIDTH = 78;

function formatLines(): string {
  const lines: string[] = [];
  for (const id of FORMAT_IDS) {
    const last = lines.at(-1);
    if (last === undefined || last.length + id.length + 2 > WIDTH) lines.push(`  ${id}`);
    else lines[lines.length - 1] = `${last}, ${id}`;
  }
  return lines.join("\n");
}

export const USAGE = `Usage: tessera <command> [options]

Commands:
  init      Write tessera.config.json for this repository
              --url <address> --project <slug> --source <file>
              [--translations <pattern with {lang}>] [--format <format>] [--force]
  push      Send the source file to the project
              [--dry-run] [--delete-removed]
  pull      Write the translations of every language to their files
              [--approved-only]
  status    Show how much of each language is approved
              [--fail-under <percent>]
  check    List what the checks found; exits with 1 when there is an error
              [--lang <code>] [--fail-on error|warning|never]
  comments   List the open comments on the strings of the project
              [--lang <code>] [--all]
  comments add <key> <text>   Ask something about a string
              [--lang <code>] [--namespace <name>]
  comments answer <thread> <text>   Answer in a thread
  comments close <thread>   Close a thread; comments reopen opens it again
  memory export   Save the approved translations as a TMX file
              [--out <file>]
  memory import <file>   Add the translations of a TMX file to the memory

Options for push, pull, status, check, comments and memory:
  --url <address>   Use this server instead of "url" in tessera.config.json

Formats:
${formatLines()}

The API key is read from the TESSERA_API_KEY environment variable.`;

const flag = { type: "boolean", default: false } as const;
const text = { type: "string" } as const;

function parse<const Options extends NonNullable<Parameters<typeof parseArgs>[0]>["options"]>(
  args: string[],
  options: Options,
) {
  try {
    return parseArgs({ args, options, strict: true, allowPositionals: false }).values;
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "The options cannot be read.");
  }
}

function parseWords<const Options extends NonNullable<Parameters<typeof parseArgs>[0]>["options"]>(
  args: string[],
  options: Options,
) {
  try {
    const { values, positionals } = parseArgs({
      args,
      options,
      strict: true,
      allowPositionals: true,
    });
    const [first, ...others] = positionals;
    return { values, first, words: others.join(" ") };
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "The options cannot be read.");
  }
}

async function comments(context: Context, args: string[]): Promise<number> {
  const [what, ...others] = args;
  switch (what) {
    case "add": {
      const given = parseWords(others, { url: text, lang: text, namespace: text });
      if (given.first === undefined || given.words === "") {
        throw new UsageError("Say which key and what to ask: comments add <key> <text>.");
      }
      const { url, lang, namespace } = given.values;
      const { client } = await connect(context, url);
      const about = { key: given.first, lang, namespace, text: given.words };
      return addComment(context, client, about);
    }
    case "answer": {
      const given = parseWords(others, { url: text });
      if (given.first === undefined || given.words === "") {
        throw new UsageError(
          "Say which thread and what to answer: comments answer <thread> <text>.",
        );
      }
      const { client } = await connect(context, given.values.url);
      return answerThread(context, client, { thread: given.first, text: given.words });
    }
    case "close":
    case "reopen": {
      const given = parseWords(others, { url: text });
      if (given.first === undefined || given.words !== "") {
        throw new UsageError(`Say which thread: comments ${what} <thread>.`);
      }
      const { client } = await connect(context, given.values.url);
      return openThread(context, client, given.first, what === "reopen");
    }
    default: {
      const options = parse(args, { url: text, lang: text, all: flag });
      const { client } = await connect(context, options.url);
      return listComments(context, client, { lang: options.lang, all: options.all });
    }
  }
}

async function connect(context: Context, url: string | undefined) {
  const config = await readConfig(context);
  const apiKey = requireKey(context);
  const client = createClient({
    url: url === undefined ? config.url : checkUrl(url, "--url"),
    project: config.project,
    apiKey,
    fetch: context.fetch,
    sleep: context.sleep,
    onWait: (seconds) =>
      context.err(`Too many requests with this API key. Trying again in ${seconds} seconds.`),
  });
  return { config, client };
}

async function dispatch(context: Context, command: string | undefined, args: string[]) {
  switch (command) {
    case "init": {
      const options = parse(args, {
        url: text,
        project: text,
        source: text,
        translations: text,
        format: text,
        force: flag,
      });
      return init(context, options);
    }
    case "push": {
      const options = parse(args, { url: text, "dry-run": flag, "delete-removed": flag });
      const { config, client } = await connect(context, options.url);
      return push(context, config, client, {
        dryRun: options["dry-run"],
        deleteRemoved: options["delete-removed"],
      });
    }
    case "pull": {
      const options = parse(args, { url: text, "approved-only": flag });
      const { config, client } = await connect(context, options.url);
      return pull(context, config, client, { approvedOnly: options["approved-only"] });
    }
    case "status": {
      const options = parse(args, { url: text, "fail-under": text });
      const { client } = await connect(context, options.url);
      return status(context, client, { failUnder: options["fail-under"] });
    }
    case "check": {
      const options = parse(args, { url: text, lang: text, "fail-on": text });
      const failOn = failOnOf(options["fail-on"]);
      const { client } = await connect(context, options.url);
      return check(context, client, { lang: options.lang, failOn });
    }
    case "comments":
      return comments(context, args);
    case "memory": {
      const [what, ...others] = args;
      if (what === "export") {
        const options = parse(others, { url: text, out: text });
        const { client } = await connect(context, options.url);
        return exportMemory(context, client, { out: options.out ?? "memory.tmx" });
      }
      const [file, ...rest] = others;
      if (what !== "import" || file === undefined || file.startsWith("-")) {
        throw new UsageError("Say what to do: memory export, or memory import <file>.");
      }
      const options = parse(rest, { url: text });
      const { client } = await connect(context, options.url);
      return importMemory(context, client, file);
    }
    case undefined:
      throw new UsageError("Say what to do: init, push, pull, status, check, comments or memory.");
    default:
      throw new UsageError(`"${command}" is not a tessera command.`);
  }
}

export async function run(argv: readonly string[], context: Context): Promise<number> {
  const [command, ...args] = argv;
  if (command === "--help" || command === "-h" || command === "help") {
    context.out(USAGE);
    return 0;
  }
  try {
    return await dispatch(context, command, args);
  } catch (error) {
    if (error instanceof UsageError) {
      context.err(`error: ${error.message}`);
      context.err("");
      context.err(USAGE);
      return 2;
    }
    if (error instanceof Failure) {
      context.err(`error: ${error.message}`);
      return 1;
    }
    throw error;
  }
}
