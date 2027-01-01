import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { KEY_VARIABLE } from "./config";
import { type Context, Failure } from "./context";

type Logins = Record<string, string>;
export type Credential = { token: string; kind: "key" | "login" };

const ONLY_OWNER = { file: 0o600, folder: 0o700 };

export const loginsFile = ({ home }: Context) => join(home, ".config", "tessera", "logins.json");

async function readLogins(context: Context): Promise<Logins> {
  const file = loginsFile(context);
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return Object.fromEntries(
        Object.entries(parsed).filter((entry): entry is [string, string] => {
          const [, token] = entry;
          return typeof token === "string";
        }),
      );
    }
  } catch {
    throw new Failure(`${file} is not valid JSON. Delete it and run tessera login again.`);
  }
  throw new Failure(`${file} must hold one JSON object. Delete it and run tessera login again.`);
}

async function writeLogins(context: Context, logins: Logins): Promise<void> {
  const file = loginsFile(context);
  await mkdir(dirname(file), { recursive: true, mode: ONLY_OWNER.folder });
  const next = `${file}.${crypto.randomUUID()}`;
  try {
    await writeFile(next, `${JSON.stringify(logins, null, 2)}\n`, { mode: ONLY_OWNER.file });
    await chmod(next, ONLY_OWNER.file);
    await rename(next, file);
  } finally {
    await rm(next, { force: true });
  }
}

export async function saveLogin(context: Context, url: string, token: string): Promise<void> {
  await writeLogins(context, { ...(await readLogins(context)), [url]: token });
}

export async function findLogin(context: Context, url: string): Promise<string | undefined> {
  return (await readLogins(context))[url];
}

export async function forgetLogin(context: Context, url: string): Promise<void> {
  const { [url]: _ended, ...others } = await readLogins(context);
  await writeLogins(context, others);
}

export async function requireCredential(context: Context, url: string): Promise<Credential> {
  const key = context.env[KEY_VARIABLE]?.trim();
  if (key !== undefined && key !== "") return { token: key, kind: "key" };
  const token = await findLogin(context, url);
  if (token !== undefined) return { token, kind: "login" };
  throw new Failure(
    `Run tessera login, or set ${KEY_VARIABLE} to an API key of the project. Create a key in the project's Settings, under API keys.`,
  );
}
