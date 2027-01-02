import { createServer as createHttpServer } from "node:http";
import { createServer as createSocketServer, type Socket } from "node:net";
import { answerAsProvider, type ProviderPerson } from "../test/stand-in-providers";

const firstPort = Number(process.env.E2E_PORT ?? 3100) + 91;
export const PROVIDERS_STUB_PORT = firstPort;
export const MAIL_STUB_PORT = firstPort + 1;
export const SIGN_IN_PORT = firstPort + 2;
export const SIGN_IN_URL = `http://localhost:${SIGN_IN_PORT}`;

export type ReceivedMail = { to: string; text: string };

const bytesOf = (text: string) =>
  text
    .replaceAll("=\r\n", "")
    .replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));

function readMail(to: string, raw: string): ReceivedMail {
  const plain = raw.slice(raw.indexOf("text/plain"), raw.indexOf("text/html"));
  const [head = "", ...rest] = plain.split("\r\n\r\n");
  const body = rest.join("\r\n\r\n");
  const bytes = head.includes("base64")
    ? Buffer.from(body.slice(0, body.indexOf("--")), "base64")
    : Buffer.from(bytesOf(body), "latin1");
  return { to, text: bytes.toString("utf8") };
}

function talkSmtp(socket: Socket, received: ReceivedMail[]) {
  let pending = "";
  let to = "";
  let inMessage = false;
  const say = (line: string) => socket.write(`${line}\r\n`);
  const obey = (line: string) => {
    const verb = line.slice(0, 4).toUpperCase();
    if (verb === "RCPT") to = line.slice(line.indexOf("<") + 1, line.indexOf(">"));
    if (verb === "DATA") {
      inMessage = true;
      say("354 go on");
    } else if (verb === "QUIT") {
      say("221 bye");
      socket.end();
    } else say("250 ok");
  };
  say("220 stand-in");
  socket.on("data", (chunk: Buffer) => {
    pending += chunk.toString("latin1");
    for (;;) {
      const end = inMessage ? "\r\n.\r\n" : "\r\n";
      const at = pending.indexOf(end);
      if (at < 0) return;
      const part = pending.slice(0, at);
      pending = pending.slice(at + end.length);
      if (!inMessage) {
        obey(part);
        continue;
      }
      inMessage = false;
      received.push(readMail(to, part));
      say("250 kept");
    }
  });
}

const closed = (server: { close: (done: () => void) => unknown }) =>
  new Promise<void>((resolve) => {
    server.close(() => resolve());
  });

export async function startMailStub(port: number) {
  const mails: ReceivedMail[] = [];
  const server = createSocketServer((socket) => talkSmtp(socket, mails));
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return { mails, stop: () => closed(server) };
}

export type SignInStubs = {
  mails: ReceivedMail[];
  become: (person: ProviderPerson | "cancels") => void;
  stop: () => Promise<void>;
};

export async function startSignInStubs(): Promise<SignInStubs> {
  let person: ProviderPerson | "cancels" = "cancels";

  const providers = createHttpServer((request, response) => {
    const url = new URL(request.url ?? "/", `http://127.0.0.1:${PROVIDERS_STUB_PORT}`);
    if (url.pathname.endsWith("/authorize")) {
      const back = new URL(url.searchParams.get("redirect_uri") ?? "");
      back.searchParams.set("state", url.searchParams.get("state") ?? "");
      if (person === "cancels") back.searchParams.set("error", "access_denied");
      else back.searchParams.set("code", "stand-in-code");
      response.writeHead(302, { location: back.href }).end();
      return;
    }
    const { status, body } = answerAsProvider(
      url.pathname,
      request.headers.authorization ?? null,
      person === "cancels" ? null : person,
    );
    response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  });
  const [mail] = await Promise.all([
    startMailStub(MAIL_STUB_PORT),
    new Promise<void>((resolve) => providers.listen(PROVIDERS_STUB_PORT, "127.0.0.1", resolve)),
  ]);

  return {
    mails: mail.mails,
    become: (next) => {
      person = next;
    },
    stop: async () => {
      providers.closeAllConnections();
      await Promise.all([mail.stop(), closed(providers)]);
    },
  };
}
