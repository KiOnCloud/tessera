# Feature map

The product described from the user's side. These names are the shared
vocabulary: use them for routes, components, tables, tests and commit scopes.
Nothing here is built yet.

## People

| Role | Can do |
|---|---|
| Owner | Everything, including managing members |
| Developer | Projects, keys, files, API keys, glossary |
| Translator | Edit and approve translations in the languages assigned to them |

## Vocabulary

| Term | Meaning |
|---|---|
| Workspace | One company or team. All data belongs to a workspace. |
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
| Glossary term | A word that must stay untranslated or has a fixed translation |
| Check | A rule a translation is tested against; an error blocks approval |
| Coverage | The share of a language's keys that are approved |

## Features

| Area | What the user does |
|---|---|
| Strings board | Sees every key with one tile per language, filters by status, searches, shows or hides languages |
| Editor | Opens a tile, reads the source and context, writes a translation, sees checks update while typing, saves a draft or approves |
| History | Sees who changed a translation and when |
| Files | Imports a source or translation file with a preview of what will change, exports one language or all |
| Glossary | Maintains terms; sees them underlined in the source |
| AI draft | Fills missing tiles with drafts that still need review |
| Team | Invites members, assigns roles and languages |
| API keys | Creates and revokes a key for one project |
| CLI | Pushes the source file, pulls translations, checks coverage in CI |

## File formats

Flat JSON, nested JSON, and Flutter ARB. An exported file keeps the key order,
indentation and metadata of the file that was imported.
