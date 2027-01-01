# The HTTP API and webhooks

With the API a program changes the strings of a project as people do on the
web. With a webhook Tessera tells your program that something changed.

Every request, its parameters and its answers are described for machines at
`/api/v1/openapi.json` on your server, as OpenAPI 3.1. Import it into an API
client or generate one from it. It needs no key. This page explains what that
description cannot.

## Making a request

Create an API key in the project's **Settings** and send it as
`Authorization: Bearer <key>`. `{project}` is the project's name in its
address, such as `my-app`.

```sh
curl -H "Authorization: Bearer $TESSERA_API_KEY" http://localhost:3000/api/v1/projects/my-app/status
```

| Under `/api/v1/projects/{project}` | What it is for | Scope to change it |
|---|---|---|
| `/status` | The project and the coverage of each language | |
| `/import`, `/export`, `/entries` | Files, as the `tessera` command uses them | `write`; `translate` for a translation file |
| `/keys`, `/keys/{key}` | Keys with their source, context, length limit and tags | `write` |
| `/keys/{key}/translations/{lang}` | One translation, its `/history` and `/suggestions` from memory | `write` or `translate` |
| `/bulk`, `/operations` | Changes to many strings, and Undo for 24 hours | `write`; `translate` for changes to translations |
| `/trash` | Deleted keys: restore them or delete them for good | `write` |
| `/tags`, `/glossary`, `/memory` | The tags in use, the glossary, the translation memory as TMX | `write` |
| `/checks`, `/checks/ignored` | What the checks find, and findings to ignore | `write` |
| `/checks/proofread` | Lets AI read translations for spelling and grammar, one part per request. With `dryRun` it only counts them | `write` |
| `/keys/{key}/screenshots`, `/screenshots/{screenshot}` | Pictures of the screens where a string appears. The body of a new one is the picture itself | `write` |
| `/publications`, `/publications/{publication}/publish`, `/publications/{publication}/versions` | The [public addresses](feature-map.md#publishing): publish now, list the versions and go back to one | `write` |
| `/comments` | Threads on the strings | `write` or `translate` |

Everything can be read with the scope `read`.

An API key belongs to one project. The login that `tessera login` makes belongs
to a person: it reaches every project that person can open in the workspace they
chose, with no more rights than they have. The header is the same. `/api/v1/projects` lists the
projects of either. `/api/v1/inbox` and `/api/v1/inbox/read` are the
notifications of a person, so a key gets 403 there.

A refused request answers with JSON `{ "error": "…" }`, always in English.

| Status | Means |
|---|---|
| 400 | The request cannot be read or cannot be done as asked |
| 401 | There is no key or login, or it is unknown, revoked or ended |
| 403 | The key has not the scope, belongs to another project, or the person has not the right. The answer does not say whether a project exists that the caller cannot open |
| 404 | There is no such key, term, thread or action in this project |
| 402 | The plan of the workspace has no room for it. Only on a server that [sells plans](billing.md) |
| 409 | It does not fit what is there, such as a name that is taken |
| 422 | A check found an error in the text, so it cannot be approved |
| 429 | More than 120 requests in a minute with one key or login. `Retry-After` says how many seconds to wait |

A list that goes on has a `nextCursor`. Pass it as `cursor` to get the next
page, until it is null.

A change made with a key shows no person in the History. Comments carry the
name of the key. A change made with a login is the change of that person.

An AI agent uses [mcp.md](mcp.md) instead.

The files of a publication are read without a key, from the `url` that
`/publications` shows for each, by any program and from any website. Send the
`ETag` back as `If-None-Match` to get 304 when nothing changed.

## Changing many strings

One request to `/bulk` looks at up to 500 keys, chosen by `keyIds` or by a
`filter` as on the Strings board. For more, send the same request again with
`cursor` set to `nextCursor` and `operation` set to the `operation` of the
first answer. Then one Undo takes everything back.

```sh
curl -X POST -H "Authorization: Bearer $TESSERA_API_KEY" -H "content-type: application/json" \
  -d '{ "action": "approve", "filter": { "tags": "release-2" }, "languages": ["vi"], "dryRun": true }' \
  http://localhost:3000/api/v1/projects/my-app/bulk
```

`dryRun` counts what would change and changes nothing. `skipped` counts what
was left alone, for each reason.

## Webhooks

A person who manages the project adds a webhook in its **Settings**, with an
address and the events to send. The signing secret is shown once.

Each message is a `POST` with a JSON body:

```json
{
  "type": "translation.updated",
  "data": {
    "id": "5f0c6a52-4b1e-4f0e-9d7c-1f1f2d3c4b5a",
    "key": "cart.empty",
    "namespace": "default",
    "lang": "vi",
    "text": "Giỏ hàng trống",
    "status": "review",
    "origin": "human",
    "stale": false
  },
  "timestamp": "2027-01-04T08:30:00.000Z",
  "project": "my-app",
  "by": "person"
}
```

`by` is `api` for a change made with an API key and `automatic` for a draft that
the project made by itself. A message never names a person. The `webhooks` part of `/api/v1/openapi.json` lists every event with
its data.

- Changing many strings sends `bulk.changed` and an import sends
  `import.completed`, not one message for each string. Read the details
  from the API.
- Changing only the tags of one key, and deleting keys in the Trash for good,
  send nothing.

### What a receiver must do

1. **Check the signature** before trusting a message. The signature follows
   [Standard Webhooks](https://www.standardwebhooks.com/), so its libraries can
   do this. By hand:

   ```js
   import { createHmac, timingSafeEqual } from "node:crypto";

   export function isFromTessera(headers, rawBody, secret) {
     const sent = headers["webhook-timestamp"];
     if (!(Math.abs(Date.now() / 1000 - Number(sent)) <= 300)) return false;
     const key = Buffer.from(secret.replace("whsec_", ""), "base64");
     const signed = `${headers["webhook-id"]}.${sent}.${rawBody}`;
     const expected = Buffer.from(
       `v1,${createHmac("sha256", key).update(signed).digest("base64")}`,
     );
     const given = Buffer.from(headers["webhook-signature"] ?? "");
     return given.length === expected.length && timingSafeEqual(given, expected);
   }
   ```

   Use the body exactly as it arrived, not parsed and written again.
2. **Answer with a status from 200 to 299 within 5 seconds.** Do slow work
   afterwards. Tessera does not follow redirects.
3. **Ignore a repeat.** A message can arrive twice. `webhook-id` is the same
   each time.
4. **Do not rely on the order.** A message that is sent again arrives after
   newer ones. `timestamp` says when the change happened.

### When a message is not accepted

It is sent again after about 1 minute, 15 minutes, 3 hours and 20 hours, and
then given up. After three failures in a row, newer messages wait up to an
hour so that a receiver that is down is not flooded. Settings lists what was
sent in the last seven days with each outcome, and sends a message again.

An address must use `https` and lead to the public internet. A server you run
yourself can allow a host in your own network with `WEBHOOK_PRIVATE_HOSTS`, as
[self-hosting.md](self-hosting.md#webhooks) describes.
