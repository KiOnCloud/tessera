import { createServer } from "node:http";
import {
  described,
  documentOf,
  partsOf,
  proofread,
  translated,
} from "../src/server/ai/recorded-claude";

export const CLAUDE_STUB_PORT = Number(process.env.E2E_PORT ?? 3100) + 90;
export const CLAUDE_STUB_KEY = "e2e-claude-key-that-opens-nothing";
export const MONTHLY_LIMIT = 7;
export const STUBBORN_REPLY = "Dòng này bỏ mất tên";

export const TYPO = { wrong: "hangf", right: "hàng" };

export const SEEN = "Hands over the money for the order. A button.";

const ANSWER_DELAY_MS = 250;
const STUB_HOST = process.env.E2E_BASE_URL === undefined ? "127.0.0.1" : "0.0.0.0";

export type StubCall = {
  path: string | undefined;
  authorization: string | undefined;
  document: Record<string, unknown>;
  seesPicture: boolean;
};

export type ClaudeStub = {
  calls: StubCall[];
  peak: () => number;
  stop: () => Promise<void>;
};

export const draftOf = (source: string) => `Bản nháp: ${source}`;

const draftFor = ({ source }: Record<string, unknown>) => {
  const text = String(source);
  return translated(text.includes("stubborn") ? STUBBORN_REPLY : draftOf(text));
};

const readingOf = (passages: unknown) =>
  proofread(
    (Array.isArray(passages) ? passages : [])
      .filter(({ text }) => String(text).includes(TYPO.wrong))
      .map(({ n }) => ({ ...TYPO, n: Number(n), kind: "spelling", why: "One letter too many" })),
  );

export async function startClaudeStub(): Promise<ClaudeStub> {
  const calls: StubCall[] = [];
  let answering = 0;
  let peak = 0;

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const document = documentOf(body);
      const seesPicture = partsOf(body).some(({ type }) => type === "image");
      const answer = seesPicture
        ? described(String(document.text), SEEN)
        : "passages" in document
          ? readingOf(document.passages)
          : draftFor(document);
      calls.push({
        path: request.url,
        authorization: request.headers.authorization,
        document,
        seesPicture,
      });
      answering += 1;
      peak = Math.max(peak, answering);
      setTimeout(() => {
        answering -= 1;
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(answer.body));
      }, ANSWER_DELAY_MS);
    });
  });
  await new Promise<void>((resolve) => server.listen(CLAUDE_STUB_PORT, STUB_HOST, resolve));

  return {
    calls,
    peak: () => peak,
    stop: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
