import { createServer } from "node:http";
import { openAiSaid } from "../src/server/ai/recorded-claude";

const firstPort = Number(process.env.E2E_PORT ?? 3100) + 94;
const SECOND_READER_PORT = firstPort + 1;

export const OPTIONAL_PORT = firstPort;
export const OPTIONAL_URL = `http://localhost:${OPTIONAL_PORT}`;
export const SECOND_MODEL = "second-model";

export const secondReaderSettings = {
  FEATURES: "ai-vendors",
  AI_SECOND_MODELS: `openai/${SECOND_MODEL}`,
  OPENAI_API_KEY: "e2e-openai-key-that-opens-nothing",
  OPENAI_BASE_URL: `http://127.0.0.1:${SECOND_READER_PORT}`,
};

export const improved = (draft: string) => `${draft} (đã đọc lại)`;

export type SecondReader = {
  documents: Record<string, unknown>[];
  fail: (isDown: boolean) => void;
  stop: () => Promise<void>;
};

export async function startSecondReader(): Promise<SecondReader> {
  const documents: Record<string, unknown>[] = [];
  let isDown = false;
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const document = JSON.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")).input);
      documents.push(document);
      response.writeHead(isDown ? 500 : 200, { "content-type": "application/json" });
      response.end(JSON.stringify(openAiSaid(improved(String(document.first_draft))).body));
    });
  });
  await new Promise<void>((resolve) => server.listen(SECOND_READER_PORT, "127.0.0.1", resolve));
  return {
    documents,
    fail: (down) => {
      isDown = down;
    },
    stop: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
