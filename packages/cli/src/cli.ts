import { parseArgs } from "node:util";
import { FORMAT_IDS } from "@tessera/core/formats/types";
import { type Client, createClient } from "./client";
import { check, failOnOf } from "./commands/check";
import { addComment, answerThread, listComments, openThread } from "./commands/comments";
import { inbox } from "./commands/inbox";
import { init } from "./commands/init";
import { login, logout } from "./commands/login";
import { bridge } from "./commands/mcp";
import { exportMemory, importMemory } from "./commands/memory";
import { proofread } from "./commands/proofread";
import { goBack, listPublications, listVersions, publish } from "./commands/publish";
import { pull } from "./commands/pull";
import { push } from "./commands/push";
import { addShot, listShots } from "./commands/shot";
import { status } from "./commands/status";
import { checkUrl, readConfig } from "./config";
import { type Context, Failure, UsageError } from "./context";
import { type Credential, requireCredential } from "./logins";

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
  login     Work as yourself: approve this terminal in your browser
  logout    End the login of this terminal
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
              [--spelling [--yes]] to let AI read the translations first
  comments   List the open comments on the strings of the project
              [--lang <code>] [--all]
  comments add <key> <text>   Ask something about a string
              [--lang <code>] [--namespace <name>]
  comments answer <thread> <text>   Answer in a thread
  comments close <thread>   Close a thread; comments reopen opens it again
  shot <key> <picture>   Add a screenshot to a string
              [--namespace <name>]
  shots <key>   List the screenshots of a string
              [--namespace <name>]
  publish   Put the texts as they are now at the public addresses of the project
              [--name <address name>]
  publish list   Show the public addresses
  publish versions   List the versions of an address
              [--name <address name>]
  publish back <version>   Show an earlier version until someone publishes again
              [--name <address name>]
  memory export   Save the approved translations as a TMX file
              [--out <file>]
  memory import <file>   Add the translations of a TMX file to the memory

  inbox     Show what is new for you
              [--all] [--read]
  mcp       Connect an AI agent that can only start local commands

Options for every command but init:
  --url <address>   Use this server instead of "url" in tessera.config.json

Formats:
${formatLines()}

An API key in the TESSERA_API_KEY environment variable goes before a login.`;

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

async function publishing(context: Context, args: string[]): Promise<number> {
  const { values, first, words } = parseWords(args, { url: text, name: text });
  const open = async () => (await connect(context, values.url)).client;
  const { name } = values;
  switch (first) {
    case undefined:
      return publish(context, await open(), name);
    case "list":
      return listPublications(context, await open());
    case "versions":
      return listVersions(context, await open(), name);
    case "back": {
      const version = Number(words);
      if (!Number.isInteger(version) || version < 1) {
        throw new UsageError("Say which version: publish back <version>.");
      }
      return goBack(context, await open(), { version, name });
    }
    default:
      throw new UsageError(
        "Say publish, publish list, publish versions or publish back <version>.",
      );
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

const clientFor = (
  context: Context,
  url: string,
  credential: Credential | null,
  project = "",
): Client =>
  createClient({
    url,
    project,
    credential,
    fetch: context.fetch,
    sleep: context.sleep,
    onWait: (seconds) => context.err(`Too many requests. Trying again in ${seconds} seconds.`),
  });

async function connect(context: Context, given: string | undefined) {
  const config = await readConfig(context);
  const url = given === undefined ? config.url : checkUrl(given, "--url");
  const credential = await requireCredential(context, url);
  return { config, client: clientFor(context, url, credential, config.project) };
}

const serverOf = async (context: Context, given: string | undefined) =>
  given === undefined ? (await readConfig(context)).url : checkUrl(given, "--url");

async function dispatch(context: Context, command: string | undefined, args: string[]) {
  switch (command) {
    case "login":
    case "logout": {
      const url = await serverOf(context, parse(args, { url: text }).url);
      const clientWith = (token: string | null) =>
        clientFor(context, url, token === null ? null : { token, kind: "login" });
      return (command === "login" ? login : logout)(context, url, clientWith);
    }
    case "inbox": {
      const options = parse(args, { url: text, all: flag, read: flag });
      const url = await serverOf(context, options.url);
      const client = clientFor(context, url, await requireCredential(context, url));
      return inbox(context, client, options);
    }
    case "mcp": {
      const url = await serverOf(context, parse(args, { url: text }).url);
      return bridge(context, { url, credential: await requireCredential(context, url) });
    }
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
      const options = parse(args, {
        url: text,
        lang: text,
        "fail-on": text,
        spelling: flag,
        yes: flag,
      });
      const failOn = failOnOf(options["fail-on"]);
      if (options.yes && !options.spelling) throw new UsageError("--yes goes with --spelling.");
      const { client } = await connect(context, options.url);
      if (options.spelling)
        await proofread(context, client, { lang: options.lang, yes: options.yes });
      return check(context, client, { lang: options.lang, failOn });
    }
    case "comments":
      return comments(context, args);
    case "shot": {
      const { values, first, words } = parseWords(args, { url: text, namespace: text });
      if (first === undefined || words === "") {
        throw new UsageError("Say which key and which picture: shot <key> <picture>.");
      }
      const { client } = await connect(context, values.url);
      return addShot(context, client, { key: first, namespace: values.namespace, file: words });
    }
    case "shots": {
      const { values, first, words } = parseWords(args, { url: text, namespace: text });
      if (first === undefined || words !== "") {
        throw new UsageError("Say which key: shots <key>.");
      }
      const { client } = await connect(context, values.url);
      return listShots(context, client, { key: first, namespace: values.namespace });
    }
    case "publish":
      return publishing(context, args);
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
      throw new UsageError(
        "Say what to do: login, init, push, pull, status, check, comments, shot, shots, publish, memory or inbox.",
      );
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
