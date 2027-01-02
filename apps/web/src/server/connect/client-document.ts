import { OutboundFailure, type ReadOutbound } from "../outbound";
import type { Client } from "../repo/connections";
import { recordOf, redirectsOf, shownName } from "./client-details";
import { OAuthProblem } from "./oauth-problem";

const MAX_DOCUMENT_BYTES = 5 * 1024;
const MAX_ADDRESS_LENGTH = 400;

const unusable = (why: string) =>
  new OAuthProblem("invalid_client", `The document at client_id ${why}.`);

export function isDocumentAddress(clientId: string): boolean {
  if (clientId.length > MAX_ADDRESS_LENGTH || !URL.canParse(clientId)) return false;
  const url = new URL(clientId);
  return (
    url.protocol === "https:" &&
    url.pathname !== "/" &&
    url.username === "" &&
    url.password === "" &&
    url.hash === "" &&
    url.href === clientId
  );
}

export async function readClientDocument(
  readPage: ReadOutbound,
  clientId: string,
  now: Date,
): Promise<Client> {
  const page = await readPage(clientId, {
    headers: { accept: "application/json", "user-agent": "Tessera" },
    mostBytes: MAX_DOCUMENT_BYTES,
  }).catch((error: unknown) => {
    if (error instanceof OutboundFailure) throw unusable("cannot be read");
    throw error;
  });
  if (page.status !== 200 || page.text === null) throw unusable("cannot be read");
  let given: unknown;
  try {
    given = JSON.parse(page.text);
  } catch {
    throw unusable("is not JSON");
  }
  const details = recordOf(given);
  if (details === null || details.client_id !== clientId) {
    throw unusable("names another client_id");
  }
  if ((details.token_endpoint_auth_method ?? "none") !== "none") {
    throw unusable("asks for a way to sign in that is not none");
  }
  return {
    id: clientId,
    kind: "document",
    name: shownName(details.client_name, new URL(clientId).host),
    redirectUris: redirectsOf(details.redirect_uris),
    secretHash: null,
    checkedAt: now,
  };
}
