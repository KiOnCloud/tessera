import { createServer, type IncomingHttpHeaders } from "node:http";

export const RECEIVER_PORT = Number(process.env.E2E_PORT ?? 3100) + 95;
const besideContainer = process.env.E2E_BASE_URL !== undefined;
const host = besideContainer ? "0.0.0.0" : "127.0.0.1";
export const RECEIVER_HOST = besideContainer ? "host.docker.internal" : "127.0.0.1";
export const RECEIVER_URL = `http://${RECEIVER_HOST}:${RECEIVER_PORT}/hooks/tessera`;

export type Received = { headers: IncomingHttpHeaders; body: string };

export async function startReceiver() {
  const received: Received[] = [];
  let answer = 204;
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      received.push({ headers: request.headers, body: Buffer.concat(chunks).toString("utf8") });
      response.writeHead(answer);
      response.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(RECEIVER_PORT, host, resolve));
  return {
    received,
    answerWith: (status: number) => {
      answer = status;
    },
    stop: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
