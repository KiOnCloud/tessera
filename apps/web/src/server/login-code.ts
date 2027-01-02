import type { BetterAuthPlugin, HookEndpointContext } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { Locale } from "~/i18n/text";
import { codeLetter } from "./letters";
import type { Db, Mailer } from "./platform";
import { Refusal } from "./refusal";
import {
  CODE_INTERVAL_MS,
  confirmAddress,
  markCodeSent,
  spendLoginCode,
  storeLoginCode,
  takeOverAccount,
  tryLoginCode,
} from "./repo/login-codes";
import { findPersonByEmail, listWaysIn, type Person } from "./repo/people";
import { hashToken, randomToken } from "./secret-token";

export type CodeDeps = {
  db: Db;
  mailer: Mailer | null;
  afterResponse(task: Promise<unknown>): void;
  maySignUp(email: string): Promise<boolean>;
};

const CODES = 1_000_000;
const FAIR = Math.floor(2 ** 32 / CODES) * CODES;

export function randomCode(): string {
  const drawn = new Uint32Array(1);
  do crypto.getRandomValues(drawn);
  while ((drawn[0] ?? FAIR) >= FAIR);
  return String((drawn[0] ?? 0) % CODES).padStart(6, "0");
}

const hashCode = (request: string, code: string) => hashToken(`${request}:${code}`);

async function sendCode(
  deps: CodeDeps & { mailer: Mailer },
  to: { requestHash: string; email: string; code: string; locale: Locale },
  now: Date,
): Promise<void> {
  const known = await findPersonByEmail(deps.db, to.email);
  if (known === null && !(await deps.maySignUp(to.email))) return;
  await markCodeSent(deps.db, to.requestHash, now);
  try {
    await deps.mailer.send(codeLetter(to.locale, to.email, to.code));
  } catch (error) {
    await markCodeSent(deps.db, to.requestHash, null);
    throw error;
  }
}

export async function requestLoginCode(
  deps: CodeDeps,
  asked: { email: string; name: string | null; network: string | null; locale: Locale },
  now: Date,
): Promise<{ request: string }> {
  const { mailer } = deps;
  if (mailer === null) throw new Refusal(503, "refusal.noEmailForCodes");
  const email = asked.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Refusal(400, "refusal.emailNotValid");
  const request = randomToken();
  const code = randomCode();
  const requestHash = await hashToken(request);
  const codeHash = await hashCode(request, code);
  const { name, network, locale } = asked;
  const stored = await storeLoginCode(
    deps.db,
    { requestHash, email, codeHash, name, network },
    now,
  );
  if (stored === "too-soon") {
    throw new Refusal(429, "refusal.codeTooSoon", { seconds: CODE_INTERVAL_MS / 1000 });
  }
  if (stored === "too-many") throw new Refusal(429, "refusal.tooManyCodes");
  deps.afterResponse(sendCode({ ...deps, mailer }, { requestHash, email, code, locale }, now));
  return { request };
}

export const OTHER_WAYS = ["keep", "end"] as const;

export type CodeAnswer =
  { state: "signed-in" } | { state: "other-ways"; waysIn: string[]; createdAs: string };

const refuse = (status: "BAD_REQUEST" | "FORBIDDEN" | "GONE", code: string, message: string) =>
  new APIError(status, { code, message });

type CodeBody = { request: string; code: string; otherWays?: (typeof OTHER_WAYS)[number] };

type Reads<Body> = {
  "~standard": {
    version: 1;
    vendor: string;
    validate(value: unknown): { value: Body };
    types?: { input: Body; output: Body };
  };
};

const asText = (value: unknown) => (typeof value === "string" ? value : "");

const codeBody: Reads<CodeBody> = {
  "~standard": {
    version: 1,
    vendor: "tessera",
    validate: (given) => {
      const body: Record<string, unknown> =
        typeof given === "object" && given !== null ? { ...given } : {};
      return {
        value: {
          request: asText(body.request),
          code: asText(body.code).normalize("NFKC").replace(/[\s-]/g, ""),
          otherWays: OTHER_WAYS.find((way) => way === body.otherWays),
        },
      };
    },
  },
};

const expired = () =>
  refuse("GONE", "CODE_EXPIRED", "This code no longer works. Ask for a new one.");

async function newPerson(
  context: HookEndpointContext["context"],
  proven: { email: string; name: string | null },
) {
  return context.internalAdapter.createUser(
    {
      email: proven.email,
      name: proven.name ?? proven.email.split("@")[0] ?? proven.email,
      emailVerified: true,
    },
    { method: "email-otp" },
  );
}

async function openKnown(
  db: Db,
  person: Person,
  otherWays: CodeBody["otherWays"],
  now: Date,
): Promise<void> {
  if (person.emailVerified) return;
  if (otherWays === "end") await takeOverAccount(db, person.id, now);
  else await confirmAddress(db, person.id, now);
}

export function loginCodePlugin(db: Db) {
  return {
    id: "tessera-login-code",
    endpoints: {
      signInWithCode: createAuthEndpoint(
        "/sign-in/code",
        { method: "POST", body: codeBody },
        async (ctx) => {
          const { request, code, otherWays } = ctx.body;
          if (!/^\d{6}$/.test(code)) {
            throw refuse("BAD_REQUEST", "CODE_FORMAT", "A code is 6 digits.");
          }
          const now = new Date();
          const requestHash = await hashToken(request);
          const proven = await tryLoginCode(db, requestHash, await hashCode(request, code), now);
          if (proven === "over") throw expired();
          if (proven === "wrong") {
            throw refuse(
              "FORBIDDEN",
              "CODE_WRONG",
              "That is not the code. After five wrong tries it stops working.",
            );
          }
          const person = await findPersonByEmail(db, proven.email);
          const asks = person !== null && !person.emailVerified;
          if (asks && otherWays === undefined) {
            const waysIn = (await listWaysIn(db, person.id)).map(({ providerId }) => providerId);
            const open: CodeAnswer = { state: "other-ways", waysIn, createdAs: person.name };
            return ctx.json(open);
          }
          if (!(await spendLoginCode(db, requestHash, now))) throw expired();
          if (person === null) await newPerson(ctx.context, proven);
          else await openKnown(db, person, otherWays, now);
          const found = await ctx.context.internalAdapter.findUserByEmail(proven.email);
          if (found === null) throw expired();
          const session = await ctx.context.internalAdapter.createSession(found.user.id);
          await setSessionCookie(ctx, { session, user: found.user });
          const done: CodeAnswer = { state: "signed-in" };
          return ctx.json(done);
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
