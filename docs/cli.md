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
| `format` | One of the [file formats](#file-formats). Read from the source file; pass `--format` when the file does not exist yet or is read as another format |
| `source` | The source file, from the directory of the config file |
| `translations` | Where each language is written. `{lang}` becomes the language code, spelled as the format spells it: `pt_BR` in ARB and `.properties`, `pt-rBR` in an Android folder. Pass `--translations` to choose it; the default sits beside the source file. A file that holds every language needs no `{lang}` |

`init` does not overwrite an existing config file unless you pass `--force`.

### Several files

A repository with more than one source file lists them under `files` instead of
`source` and `translations`. Each goes to its own
[namespace](feature-map.md#file-formats) of the project, `default` when it
names none, and may have its own format:

```json
{
  "url": "http://localhost:3000",
  "project": "my-app",
  "files": [
    {
      "format": "json-flat",
      "source": "locales/en.json",
      "translations": "locales/{lang}.json"
    },
    {
      "namespace": "android",
      "format": "android-xml",
      "source": "app/src/main/res/values/strings.xml",
      "translations": "app/src/main/res/values-{lang}/strings.xml"
    }
  ]
}
```

A `format` beside `files` is the format of every file that names none.

### File formats

| `format` | Files | Languages |
|---|---|---|
| `json-flat`, `json-nested`, `i18next` | `locales/{lang}.json` | One each |
| `yaml`, `yaml-flat` | `locales/{lang}.yaml` | One each |
| `yaml-rails` | `config/locales/{lang}.yml` | One or several |
| `arb` | `lib/l10n/app_{lang}.arb` | One each |
| `properties` | `messages.properties`, `messages_{lang}.properties` | One each |
| `resx` | `Strings.resx`, `Strings.{lang}.resx` | One each |
| `po` | `messages.pot`, `po/{lang}.po` | One each |
| `xliff` | `messages.xlf`, `messages.{lang}.xlf` | The source and one |
| `xliff-apple` | `{lang}.xliff`, as Xcode exports it | The source and one |
| `android-xml`, `compose-xml` | `values/strings.xml`, `values-{lang}/strings.xml` | One each |
| `ios-strings`, `ios-stringsdict` | `{lang}.lproj/Localizable.strings` or `.stringsdict` | One each |
| `xcstrings` | `Localizable.xcstrings` | All in one file |
| `csv`, `xlsx` | `translations.csv`, `translations.xlsx` | All in one file, a column for each |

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
read locally: a file that is not valid for its format stops the push. A source
string whose plural or select syntax cannot be read, and a string of the file
that Tessera leaves out, are reported as warnings.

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

A JSON or ARB file is written in the layout of the source file that was pushed
last. A file of any other format is changed in place: comments, order and
indentation stay, and only the strings that differ are rewritten. A
translation the format cannot hold is left out of the file and named in a
warning.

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

### comments

```sh
npx tessera comments
```

Lists the open [comments](feature-map.md#comments-and-notifications) on the
strings of the project, the newest thread first, with the id of each thread.
People appear as "someone": an API key does not see the names of members.

```sh
npx tessera comments --lang vi --all
```

Shows the threads about one language, closed ones too.

```sh
npx tessera comments add cart.empty --lang vi Is this about the basket or the order
```

Asks something about a string, in one language or, without `--lang`, about the
string itself. `--namespace` picks another file of the project than `default`.
The comment carries the name of the API key and notifies the people who can edit
the project. An `@name` in it stays plain text.

`tessera comments answer <thread> <text>` answers in a thread,
`tessera comments close <thread>` closes it and `tessera comments reopen <thread>`
opens it again. They need a key that may write or translate.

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

### Too many requests

A server takes 120 requests a minute from one key. When a command reaches that,
it says so, waits as long as the server asks and goes on. It gives up after
waiting three times.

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

The command is a thin client of these endpoints, which other tools may call
directly. Send the key as `Authorization: Bearer <key>`. `<project>` is the
project's name in its address.

| Request | Does |
|---|---|
| `GET /api/v1/projects/<project>/status` | Returns the project, its languages and the coverage of each language |
| `POST /api/v1/projects/<project>/import` | Imports a file. The JSON body has `kind`, `filename`, and the file as `text` or, when it is not UTF-8 text, as `base64`. `kind` is `source`, `translation` with a `lang` and a `status` (`review` or `approved`), or `every-language` with a `status`, for a file that holds the source and its translations. `format` is the format of the file when it is not that of the project. A file with the source may set `deleteRemoved`. `namespace` names the file of the project, `default` when left out. With `?dryRun=1` it returns the preview and writes nothing |
| `GET /api/v1/projects/<project>/export?lang=<code>` | Returns the file of one language. `approvedOnly=1` leaves out translations in review, `namespace=<name>` picks another file of the project than `default`, and `format=<format>` writes another format than that of the project. The header `x-tessera-losses` counts the texts that do not fit the format |
| `GET /api/v1/projects/<project>/entries?lang=<code>` | Returns `entries`, each with `name`, `text` and, in the source language, `context`. Takes `approvedOnly` and `namespace` too |
| `GET /api/v1/projects/<project>/checks` | Returns `findings`, how many translations were `checked`, and `nextCursor`. `?lang=<code>` looks at one language; pass `?cursor=` with `nextCursor` until it is null |
| `GET /api/v1/projects/<project>/comments` | Returns `threads`, each with its `key`, `lang` (null for the whole string), `open` and `comments`, and `nextCursor`. `?state=` takes `open` (the default), `closed` or `all`; `?lang=<code>` looks at one language and `?lang=` at whole strings |
| `POST /api/v1/projects/<project>/comments` | Writes a comment. The JSON body has `text` and either `thread`, to answer, or `key` with an optional `namespace` and `lang`, to start a thread. Returns `commentId` and the `thread` |
| `PATCH /api/v1/projects/<project>/comments/<thread>` | Closes a thread with `{"open": false}` or opens it again with `{"open": true}` |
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
