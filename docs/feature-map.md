# Feature map

The product described from the user's side. These names are the shared
vocabulary: use them for routes, components, tables, tests and commit scopes.
Built so far: accounts, workspaces, Team, projects with their target languages,
the Glossary and Files. The rules for keys, translations, status, history, coverage
and checks exist on the server; their screens are planned, like everything
else.

## People

| Role | Can do |
|---|---|
| Owner | Everything, including managing members |
| Developer | Projects, keys, files, API keys, glossary |
| Translator | Edit and approve translations in the languages assigned to them |

An owner and a developer may also edit and approve translations in every
language of a project.

## Vocabulary

| Term | Meaning |
|---|---|
| Workspace | One company or team. All data belongs to a workspace. |
| Member | A person in a workspace, with one role and, for a translator, assigned languages |
| Invitation | An offer for one email address to join a workspace with a role and languages |
| Invite link | The link that accepts an invitation. It works once, expires after 7 days, and only its hash is stored |
| Project | One software product: a source language and its target languages |
| Key | A named string in the product, such as `checkout.pay` |
| Source | The text of a key in the source language |
| Context | A note telling translators where the string appears |
| Placeholder | A variable inside a string, such as `{amount}` |
| Translation | The text of one key in one target language |
| Tile | One translation as shown on the board: a key in a language |
| Missing | A tile with no translation |
| To review | A tile with a translation nobody has approved |
| Approved | A tile a permitted person has approved |
| Stale | A translation written before the source last changed |
| Origin | Who wrote a translation: a person, AI, or an import |
| Glossary term | A word or phrase with a rule: keep it as it is, or use a fixed translation in each language |
| Check | A rule a translation is tested against. An error blocks approval; a warning does not |
| Coverage | The share of a language's keys that are approved |

## Features

| Area | What the user does |
|---|---|
| Strings board | Sees every key with one tile per language, filters by status, searches, shows or hides languages |
| Editor | Opens a tile, reads the source and context, writes a translation, sees checks update while typing, saves a draft or approves |
| History | Sees who changed a translation and when |
| Files | An owner or developer imports a source or translation file after a preview of what will change, and exports one language or all languages as a zip |
| Glossary | An owner or developer adds, edits and deletes terms; everyone reads them. Underlining terms in the source is planned with the Editor |
| AI draft | Fills missing tiles with drafts that still need review |
| Account | Signs up through an invite link (or an allow-listed email, or as the first person on a new server), signs in, resets a forgotten password by email |
| Workspaces | Creates a workspace and switches between the workspaces they belong to |
| Projects | Creates a project with a source language and a file format, renames it, adds and removes target languages, sees coverage per language. Removing a language hides its translations; adding it again brings them back |
| Team | Invites members by link or email, assigns roles and languages, renews or cancels invitations, removes members |
| API keys | Creates and revokes a key for one project |
| CLI | Pushes the source file, pulls translations, checks coverage in CI |

## Checks

| Check | Level | Passes when |
|---|---|---|
| Placeholders | Error | The translation has the same placeholders as the source, in any order |
| Plural and select | Error | The source has a plural or select, and the translation's syntax can be read. A language may use fewer or more plural forms than the source |
| Length | Warning | The translation is within the key's character limit, counted as a reader sees characters |
| Edge spaces | Warning | Leading and trailing spaces match the source |
| Glossary | Warning | Each term found in the source is kept, or translated as the glossary says |

A project's file format decides what counts as a placeholder. Flutter ARB
reads `{name}`. The JSON formats read `{{name}}`, `{name}` and printf
(`%s`, `%1$s`). A term matches whole words, except in scripts written without
spaces, such as Japanese, Chinese and Thai, where it matches anywhere.

## File formats

Flat JSON, nested JSON, and Flutter ARB, up to 5 MB a file. The format is read
from the file and can be corrected before the preview. A broken file is refused
with the line and column of the mistake.

An exported file keeps the key order, indentation, line endings and metadata of
the last source file that was imported, so exporting what was imported gives
the same bytes. A key added on the web goes after the keys of that file. In
nested JSON a dot in a key name separates groups. In ARB the `description` of
`@key` is the Context; the other attributes of `@key` are kept as they are.

| Import of | What happens |
|---|---|
| A source file | New keys are added. A changed source text marks its translations Stale and sends approved ones back to To review. Keys that are not in the file stay, unless the person ticks the box to delete them |
| A translation file | Imported as To review or as Approved. An approved import still runs the checks: a translation that fails one is imported as To review. Keys the project does not have and empty texts are skipped |

An export can hold only approved translations. A key without a translation
either stays in the file with an empty text, or is left out. File names are
`<language>.json` and `app_<language>.arb`.
