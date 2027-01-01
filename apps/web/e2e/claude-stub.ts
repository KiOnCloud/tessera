import { createServer } from "node:http";
import { translated } from "../src/server/ai/recorded-claude";

export const CLAUDE_STUB_PORT = Number(process.env.E2E_PORT ?? 3100) + 90;
export const CLAUDE_STUB_KEY = "e2e-claude-key-that-opens-nothing";
export const MONTHLY_LIMIT = 7;
export const STUBBORN_REPLY = "Dòng này bỏ mất tên";

const ANSWER_DELAY_MS = 250;
const STUB_HOST = process.env.E2E_BASE_URL === undefined ? "127.0.0.1" : "0.0.0.0";

export type StubCall = {
  path: string | undefined;
  authorization: string | undefined;
  document: Record<string, unknown>;
};

export type ClaudeStub = {
  calls: StubCall[];
  peak: () => number;
  stop: () => Promise<void>;
};

export const draftOf = (source: string) => `Bản nháp: ${source}`;

export async function startClaudeStub(): Promise<ClaudeStub> {
  const calls: StubCall[] = [];
  let answering = 0;
  let peak = 0;

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const document: Record<string, unknown> = JSON.parse(body.messages[0].content);
      const source = String(document.source);
      calls.push({ path: request.url, authorization: request.headers.authorization, document });
      answering += 1;
      peak = Math.max(peak, answering);
      setTimeout(() => {
        answering -= 1;
        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify(
            translated(source.includes("stubborn") ? STUBBORN_REPLY : draftOf(source)).body,
          ),
        );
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
