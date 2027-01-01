# The tessera command

`tessera` keeps the translation files of a repository in step with a Tessera
project. It sends the source file up, writes the translations back, and tells a
pipeline how much of each language is approved. It works the same against the
hosted service and against a server you run yourself.

It needs Node.js 24.15 or newer and an API key of the project. The commands
below use `http://localhost:3000`, the address of a server started with
`pnpm --filter @tessera/web start`; use the address of your own server instead.

## Install

The package is not on npm yet. Until it is, build and pack it in a clone of the
Tessera repository:

```sh
pnpm --filter @tessera/cli run build
cd packages/cli && pnpm pack
```

That writes `packages/cli/tessera-cli-0.0.0.tgz`. In your own project, install
that file as a development dependency with `npm install --save-dev` and the
path to it. `npx tessera` then runs the command.

The package is under the [PolyForm Noncommercial License 1.0.0](../LICENSE),
for noncommercial use only, and carries its `LICENSE` file.

## Set up a repository

1. In the project's **Settings**, under **API keys**, a person who
   manages the project creates a key. It is shown once. A key works for that one
   project, within its scopes: `read` for `pull`, `status` and `check`, `write`
   for `push`, and `translate` for a job that may send translations but never
   the source. Revoking it stops it at once.
2. Give the key to the shell or the pipeline as `TESSERA_API_KEY`. It is read
   from the environment only, and a key written into the config file is
   refused, so it cannot end up in the repository.
3. Write the config file:

```sh
npx tessera init --url http://localhost:3000 --project my-app --source locales/en.json
```

`init` writes `tessera.config.json`, which belongs in the repository:

```json
{
  "url": "http://localhost:3000",
  "project": "my-app",
  "format": "json-flat",
  "source": "locales/en.json",
  "translations": "locales/{lang}.json"
}
```

| Setting | Meaning |
|---|---|
| `url` | Address of the Tessera server |
| `project` | The project's name in its address: `/p/my-app` |
| `format` | `json-flat`, `json-nested` or `arb`. Read from the source file; pass `--format` when the file does not exist yet |
| `source` | The source file, from the directory of the config file |
| `translations` | Where each language is written. `{lang}` becomes the language code. Pass `--translations` to choose it; the default sits beside the source file, and is `app_{lang}.arb` for ARB |

`init` does not overwrite an existing config file unless you pass `--force`.

## Commands

Run them in the directory that holds `tessera.config.json`.

### push

```sh
npx tessera push --dry-run
```

Lists the keys a push would add, the keys whose source text would change and
the keys that are no longer in the file, and writes nothing.

```sh
npx tessera push
```

Sends the source file. New keys are added. A changed source text sends the
approved translations of that key back to review. Before sending, the file is
read locally: a file that is not valid for the project's format stops the push,
and a source string whose plural or select syntax cannot be read is reported as
a warning.

```sh
npx tessera push --delete-removed
```

Also deletes the keys that are no longer in the file. Without this flag they
stay in the project.

### pull

```sh
npx tessera pull
```

Writes one file for each target language to the path in `translations`,
creating directories as needed. A file is left alone when nothing in it
changed, and a key without a translation is left out, so the diff shows only
the strings that changed.

```sh
npx tessera pull --approved-only
```

Leaves out translations that nobody has approved yet.

### status

```sh
npx tessera status
```

Shows, for each language, how many keys are approved, in review and missing.

```sh
npx tessera status --fail-under 100
```

Exits with 1 while any language has less than that percentage of its keys
approved. Use it to stop a release that is not fully translated.

### check

```sh
npx tessera check
```

Lists what the [checks](feature-map.md#checks) found in the translations of the
project, grouped by language, and exits with 1 when one of them is an error.
Ignored findings and checks that are off are left out.

```sh
npx tessera check --lang vi --fail-on warning
```

Looks at one language and also fails on a warning. `--fail-on never` only
reports.

### memory

```sh
npx tessera memory export --out memory.tmx
```

Writes the [translation memory](feature-map.md#translation-memory) as TMX, the
format translation tools exchange. Without `--out` the file is `memory.tmx`. A
memory of more than 10,000 translations is written as `memory.tmx`,
`memory-2.tmx` and so on.

```sh
npx tessera memory import memory.tmx
```

Adds the translations of a TMX file to the memory and counts the entries it
left out. It changes no string; the texts are suggested in the Editor and fill
keys that are added later.

### Another server

`push`, `pull` and `status` take `--url <address>` to use a server other than
the one in the config file, for example a staging server.

### Exit codes

| Code | Meaning |
|---|---|
| 0 | Done |
| 1 | The command failed, `--fail-under` was not met, or `check` found an error. The reason is on standard error |
| 2 | The command line could not be understood |

## GitHub Actions

Store the key as the repository secret `TESSERA_API_KEY`. Both workflows assume
the CLI is a development dependency of the repository.

Push the source file when it changes on the main branch:

```yaml
name: push source strings

on:
  push:
    branches: [main]
    paths: [locales/en.json, tessera.config.json]

permissions:
  contents: read

jobs:
  push:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npm ci
      - run: npx tessera push
        env:
          TESSERA_API_KEY: ${{ secrets.TESSERA_API_KEY }}
```

Pull approved translations every working day and open a pull request when
something changed. The repository must allow GitHub Actions to create pull
requests (Settings, Actions, General).

```yaml
name: pull translations

on:
  schedule:
    - cron: "0 6 * * 1-5"
  workflow_dispatch:

permissions:
  contents: write
  pull-requests: write

jobs:
  pull:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npm ci
      - run: npx tessera pull --approved-only
        env:
          TESSERA_API_KEY: ${{ secrets.TESSERA_API_KEY }}
      - name: Open a pull request when translations changed
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          if [ -z "$(git status --porcelain -- locales)" ]; then
            echo "No translation changed."
            exit 0
          fi
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git switch -C tessera/translations
          git add locales
          git commit -m "chore(i18n): update translations"
          git push --force origin tessera/translations
          if [ "$(gh pr list --head tessera/translations --state open --json number --jq length)" = "0" ]; then
            gh pr create --base main --head tessera/translations \
              --title "Update translations" \
              --body "Approved translations pulled from Tessera."
          fi
```

To keep a release from shipping untranslated, add
`npx tessera status --fail-under 100` as a step of the release workflow.

## The HTTP API

The command is a thin client of five endpoints, which other tools may call
directly. Send the key as `Authorization: Bearer <key>`. `<project>` is the
project's name in its address.

| Request | Does |
|---|---|
| `GET /api/v1/projects/<project>/status` | Returns the project, its languages and the coverage of each language |
| `POST /api/v1/projects/<project>/import` | Imports a file. The JSON body has `kind` (`source` or `translation`), `filename`, `text`, and for a translation `lang` and `status` (`review` or `approved`); a source file may set `deleteRemoved`. `namespace` names the file of the project, `default` when left out. With `?dryRun=1` it returns the preview and writes nothing |
| `GET /api/v1/projects/<project>/export?lang=<code>` | Returns the file of one language. `approvedOnly=1` leaves out translations in review, and `namespace=<name>` picks another file of the project than `default` |
| `GET /api/v1/projects/<project>/checks` | Returns `findings`, how many translations were `checked`, and `nextCursor`. `?lang=<code>` looks at one language; pass `?cursor=` with `nextCursor` until it is null |
| `GET /api/v1/projects/<project>/memory?part=<n>` | Returns one part of the translation memory as TMX. The header `x-tessera-parts` says how many parts there are |
| `POST /api/v1/projects/<project>/memory` | Adds a TMX file to the memory. The JSON body has `filename` and `text`. Returns how many translations were `saved` and how many were `skipped` for each reason |

```sh
curl -H "Authorization: Bearer $TESSERA_API_KEY" http://localhost:3000/api/v1/projects/my-app/status
```

A refused request answers with JSON `{ "error": "…" }`: 400 for a request that
cannot be read, 401 for a missing, unknown or revoked key, 403 for a key of
another project, and 429 with a `Retry-After` header after more than 120
requests with one key in a minute. A key of another project gets the same 403
whether or not the project it asked for exists.
