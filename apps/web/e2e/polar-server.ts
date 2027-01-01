import { createServer, type IncomingMessage } from "node:http";
import { createStandInPolar } from "../test/stand-in-polar";

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(Buffer.from(part));
  const text = Buffer.concat(parts).toString("utf8");
  return text === "" ? {} : JSON.parse(text);
}

const page = (title: string, content: string) =>
  `<!doctype html><title>${title}</title><h1>${title}</h1>${content}`;

export async function startPolarServer(
  port: number,
  products: Parameters<typeof createStandInPolar>[1],
  tell: string,
) {
  const url = `http://localhost:${port}`;
  const polar = createStandInPolar(url, products);
  const state = { isSilent: false };
  const deliver = async (type: string, entry: Record<string, unknown>, id?: string) => {
    const response = await fetch(tell, await polar.eventAbout(type, entry, id));
    return response.status;
  };
  const server = createServer(async (request, response) => {
    const address = new URL(request.url ?? "/", url);
    const html = (content: string) =>
      response.writeHead(200, { "content-type": "text/html" }).end(content);
    const checkoutId = address.pathname.match(/^\/checkout\/([\w-]+)$/)?.[1];
    if (checkoutId !== undefined && request.method === "POST") {
      const { kind, entry } = polar.pay(checkoutId);
      const type = kind === "order" ? "order.paid" : "subscription.active";
      if (!state.isSilent) await deliver(type, entry);
      const back = String(polar.checkouts.get(checkoutId)?.success_url);
      response.writeHead(303, { location: back }).end();
    } else if (checkoutId !== undefined) {
      html(page("Stand-in checkout", `<form method="post"><button>Pay</button></form>`));
    } else if (address.pathname === "/portal") {
      html(page("Stand-in portal", ""));
    } else {
      const { status, body } = polar.answer(
        request.method ?? "GET",
        address.href,
        request.headers.authorization ?? null,
        await readBody(request),
      );
      response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    }
  });
  await new Promise<void>((resolve) => server.listen(port, resolve));
  return {
    url,
    polar,
    state,
    deliver,
    stop: () => new Promise((resolve) => server.close(resolve)),
  };
}
