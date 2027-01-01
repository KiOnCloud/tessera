# Your app, in every language your users speak

Developers push the texts of an app, translators work on them in the browser, AI drafts what is missing, and approved translations go back to the repository.

## Push from the repository

One command sends the source file. Tessera shows what is new, what changed and which translations that makes stale. A change to many strings can be undone, and a deleted key waits 30 days in the trash.

```sh
npx tessera login
npx tessera init
npx tessera push
```

## Translate on a board

Every key is a row and every language a tile. The editor shows the context, screenshots, glossary terms and what was approved for similar texts. Checks run while you type, so a translation that drops a placeholder cannot be approved.

## Let AI write the first draft

Claude drafts the missing texts with your glossary and your earlier translations at hand. A draft stays a draft: a person approves what your users read.

## Bring it back

`tessera pull` writes the approved texts into the files of your app, with comments and order kept. A pipeline can do it every night and open a pull request. Or publish the texts at an address and change them without a release.

## Works with what you have

Tessera reads and writes [19 file formats](/formats), from JSON to Android, iOS, Flutter, .NET and gettext. An [HTTP API](/docs/api), webhooks and an [MCP address for AI agents](/docs/mcp) connect the rest.

## Run it yourself

Tessera runs on Cloudflare Workers or in one Docker container with a SQLite file. The source is public, and its licence allows noncommercial use. [Self-hosting](/docs/self-hosting) has every step.
