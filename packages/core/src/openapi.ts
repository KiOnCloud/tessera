import { API_ENDPOINTS, type ApiEndpoint, PATH_PARAMETERS, pathOf } from "./api-contract";
import * as schemas from "./api-schemas";
import type { AnySchema, JsonSchema } from "./json-schema";
import { WEBHOOK_DATA, webhookBody } from "./webhook-schemas";
import {
  WEBHOOK_EVENTS,
  WEBHOOK_ID_HEADER,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_TIMESTAMP_HEADER,
} from "./webhooks";

type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };
type Parameter = {
  name: string;
  in: "path" | "query" | "header";
  required: boolean;
  description: string;
  schema: JsonSchema;
};
type Operation = Readonly<Record<string, unknown>>;
export type OpenApiDocument = {
  openapi: string;
  info: Readonly<Record<string, Json>>;
  servers: readonly { url: string }[];
  tags: readonly { name: string }[];
  security: readonly Readonly<Record<string, readonly string[]>>[];
  paths: Readonly<Record<string, Readonly<Record<string, Operation>>>>;
  webhooks: Readonly<Record<string, { post: Operation }>>;
  components: {
    securitySchemes: Readonly<Record<string, Json>>;
    schemas: Readonly<Record<string, JsonSchema>>;
  };
};

const ERRORS = {
  400: "The request cannot be read or cannot be done as asked",
  401: "There is no API key or login, or it is not valid",
  403: "The caller may not do this, or the API key belongs to another project",
  404: "There is no such thing in this project",
  409: "It does not fit what is there",
  422: "A check found an error in the text",
  429: "Too many requests; the header retry-after says how many seconds to wait",
} as const;
const EVERYWHERE = [400, 401, 403, 429] as const;

const json = ({ json: schema }: AnySchema) => ({ "application/json": { schema } });

const pathParameters = (path: string): Parameter[] =>
  [...path.matchAll(/\{(\w+)\}/g)].map(([, name = ""]) => ({
    name,
    in: "path",
    required: true,
    description: PATH_PARAMETERS[name] ?? name,
    schema: { type: "string" },
  }));

function answerOf({ answer }: ApiEndpoint) {
  const { description } = answer;
  if ("schema" in answer) return { description, content: json(answer.schema) };
  if ("file" in answer) {
    return { description, content: { [answer.file]: { schema: { type: "string" } } } };
  }
  return { description };
}

function errorsOf(endpoint: ApiEndpoint): (keyof typeof ERRORS)[] {
  const changes = endpoint.method !== "GET";
  return [
    ...EVERYWHERE,
    ...(endpoint.path.includes("{") || changes ? [404 as const] : []),
    ...(changes ? [409 as const] : []),
    ...(endpoint.id === "saveTranslation" ? [422 as const] : []),
  ];
}

function bodyOf({ body, bodyFile }: ApiEndpoint) {
  const content =
    body === undefined
      ? bodyFile && Object.fromEntries(bodyFile.map((type) => [type, {}]))
      : json(body);
  return content === undefined ? {} : { requestBody: { required: true, content } };
}

function operationOf(endpoint: ApiEndpoint): Operation {
  const mays = endpoint.scopes.join(" or ");
  return {
    operationId: endpoint.id,
    tags: [endpoint.group],
    summary: endpoint.summary,
    description: [endpoint.note, `The API key or login needs: ${mays}.`].filter(Boolean).join(" "),
    parameters: [
      ...pathParameters(pathOf(endpoint)),
      ...(endpoint.query ?? []).map(({ name, description, schema, required = false }) => ({
        name,
        in: "query",
        required,
        description,
        schema: schema.json,
      })),
    ],
    ...bodyOf(endpoint),
    responses: Object.fromEntries([
      [String(endpoint.answer.status), answerOf(endpoint)],
      ...errorsOf(endpoint).map((status) => [
        String(status),
        { description: ERRORS[status], content: json(schemas.error) },
      ]),
    ]),
  };
}

function pathsOf(endpoints: readonly ApiEndpoint[]) {
  const paths: Record<string, Record<string, Operation>> = {};
  for (const endpoint of endpoints) {
    const path = pathOf(endpoint);
    paths[path] = { ...paths[path], [endpoint.method.toLowerCase()]: operationOf(endpoint) };
  }
  return paths;
}

const signedHeaders: Parameter[] = (
  [
    [WEBHOOK_ID_HEADER, "The id of the event, the same each time it is sent"],
    [WEBHOOK_TIMESTAMP_HEADER, "When this attempt was made, in seconds since 1970"],
    [
      WEBHOOK_SIGNATURE_HEADER,
      "v1, and the HMAC-SHA256 of id.timestamp.body with the signing secret, in base64",
    ],
  ] as const
).map(([name, description]) => ({
  name,
  in: "header",
  required: true,
  description,
  schema: { type: "string" },
}));

function webhooksOf() {
  return Object.fromEntries(
    WEBHOOK_EVENTS.map((type) => {
      const { about, data } = WEBHOOK_DATA[type];
      const post = {
        operationId: `on ${type}`,
        tags: ["Webhooks"],
        summary: about,
        parameters: signedHeaders,
        requestBody: { required: true, content: json(webhookBody(type, data)) },
        responses: { "2XX": { description: "The message arrived. Anything else is sent again" } },
      };
      return [type, { post }];
    }),
  );
}

export function openApiDocument(origin: string): OpenApiDocument {
  const used = API_ENDPOINTS.flatMap(({ body, answer }) => [
    ...(body === undefined ? [] : [body]),
    ...("schema" in answer ? [answer.schema] : []),
  ]);
  const groups = [...new Set(API_ENDPOINTS.map(({ group }) => group)), "Webhooks"];
  return {
    openapi: "3.1.0",
    info: {
      title: "Tessera API",
      version: "1",
      description:
        "Read and change the strings of a project. Make an API key in the project's settings, or log in with the tessera command.",
    },
    servers: [{ url: origin }],
    tags: groups.map((name) => ({ name })),
    security: [{ apiKey: [] }],
    paths: pathsOf(API_ENDPOINTS),
    webhooks: webhooksOf(),
    components: {
      securitySchemes: { apiKey: { type: "http", scheme: "bearer" } },
      schemas: Object.assign({}, ...[schemas.error, ...used].map(({ names }) => names)),
    },
  };
}
