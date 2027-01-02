# Quality gates

How this repository stays trustworthy when most changes are written by AI
agents. The approach follows Lauren Tan's talk "All Code Is Slop (Except Mine)":
correctness belongs in deterministic checks, and prose instructions are the
weakest layer.

A rule counts as enforced only when a command fails without it. Everything else
is listed as pending, with the point at which it becomes enforceable.

## Enforced now

| Rule | Enforced by | Runs |
|---|---|---|
| Commit messages carry no AI attribution, co-author trailer or session link | `scripts/check-commit-message.sh` with `scripts/ai-attribution-patterns.txt` | `commit-msg` hook, `pre-push` hook, CI |
| Commits are not authored or committed under an AI tool identity | `scripts/check-commit-identity.sh` with `scripts/ai-identity-patterns.txt` | `pre-commit` hook, `pre-push` hook, CI |
| No pushed commit breaks the two rules above, whichever hook was skipped | `scripts/check-pushed-commits.sh` | `pre-push` hook |
| The commit and push policies themselves keep working | `scripts/check-commit-message.test.sh`, `scripts/check-pushed-commits.test.sh` | `scripts/check.sh` |
| `AGENTS.md` stays within 80 lines | `scripts/check.sh` | `pre-commit` hook, `pre-push` hook, CI |
| `CLAUDE.md` and `GEMINI.md` only import `AGENTS.md` | `scripts/check.sh` | `pre-commit` hook, `pre-push` hook, CI |
| Hooks are tracked as executable and installed in the clone | `scripts/check.sh` | `pre-commit` hook, `pre-push` hook, CI |
| Dependencies are installed before any check runs; the failure names `sh scripts/setup.sh` | `scripts/check.sh` | `pre-commit` hook, `pre-push` hook, CI |
| Code is formatted, and passes the recommended lint rules | `biome check` with `biome.json` | `scripts/check.sh` |
| Types are strict, including `noUncheckedIndexedAccess`; check scripts are type-checked too | `tsc --noEmit` with `tsconfig.base.json` | `scripts/check.sh` |
| No explicit `any`, no non-null assertion, no `console.log` (`error`, `warn` and `info` are allowed) | Biome `noExplicitAny`, `noNonNullAssertion`, `noConsole` | `scripts/check.sh` |
| `useEffect` and `useLayoutEffect` exist only in `apps/web/src/hooks/`; React is imported by name elsewhere so the ban cannot be bypassed through `React.useEffect` | Biome `noRestrictedImports` | `scripts/check.sh` |
| `drizzle-orm` is imported only in `apps/web/src/server/{db,repo,platform}/` | Biome `noRestrictedImports` | `scripts/check.sh` |
| `process.env`, `node:*`, `cloudflare:*`, `@libsql/*` and `nodemailer` are used only in `apps/web/src/server/platform/` | Biome `noProcessEnv`, `noNodejsModules`, `noRestrictedImports` | `scripts/check.sh` |
| No SDK of another AI vendor is imported; they are called over HTTPS in `apps/web/src/server/ai/vendors/` | Biome `noRestrictedImports` | `scripts/check.sh` |
| The Claude SDK (`@anthropic-ai/*`) is imported only in `apps/web/src/server/ai/` | Biome `noRestrictedImports` | `scripts/check.sh` |
| `packages/core` imports nothing from `apps/`, from `node:*` or from a runtime-specific package | Biome `noRestrictedImports`, `noNodejsModules` | `scripts/check.sh` |
| Every lint rule above rejects a fixture in each directory it covers, and accepts it where it is allowed | `scripts/lint-rules.test.mjs` with `scripts/lint-fixtures/` | `scripts/check.sh` |
| Source under `apps/` and `packages/` has no comments, except tool directives with a reason and comments that carry a URL | `scripts/check-comments.mjs`, tested by `scripts/check-comments.test.mjs` | `scripts/check.sh` |
| Every installed dependency carries a licence from `scripts/allowed-licenses.txt`; a development-only tool may be excepted by package name in `scripts/license-exceptions.txt`, which allows that licence for no other package | `scripts/check-licenses.mjs`, tested by `scripts/check-licenses.test.mjs` | `scripts/ci.sh` |
| The app builds for both targets, Cloudflare Workers and Node, from one source, and the Worker bundle passes a deploy dry run | `build:workers`, `wrangler deploy --dry-run` and `build:node` in `apps/web` | `scripts/ci.sh` |
| Repository functions behave the same on D1 and on libSQL, including all-or-nothing `db.batch()` writes | every `*.integration.test.ts`, run by the `integration-d1` and `integration-libsql` Vitest projects | `scripts/ci.sh` |
| Every server function and server route handler checks permission through `guarded`, `guardedProject` or `guardedProjectRoute`; one that a visitor may reach uses `publicFn` or `publicRoute` and is listed in `scripts/public-entry-points.txt` | `scripts/check-guarded-entry-points.mjs`, tested by `scripts/check-guarded-entry-points.test.mjs` | `scripts/check.sh` |
| A server function about a project takes `ProjectInput`, so a caller that leaves out the project does not compile | `scripts/check-guarded-entry-points.mjs`, TypeScript | `scripts/check.sh` |
| Each role may do exactly the actions in the permission matrix, and a visitor who is not signed in may do none | `apps/web/src/server/authz.test.ts` | `scripts/check.sh` |
| Sign-up is by invitation, allow-list or first user only; invitations bind to one email, are stored hashed and survive a double accept; members of one workspace cannot reach another; a password reset link works once | `apps/web/src/server/team.integration.test.ts` on D1 and libSQL | `scripts/ci.sh` |
| Every way to sign in follows the same rule for who may have an account; an unverified address opens nothing; a code works once, for one browser, ten minutes and five tries; codes and password guesses are limited, alike for known and unknown addresses; provider tokens are not stored | `apps/web/src/server/sign-in.integration.test.ts` on D1 and libSQL, `apps/web/e2e/sign-in.spec.ts` with a mail server and providers that stand in | `scripts/ci.sh`, `.github/workflows/e2e.yml` |
| A person who signs in on a shared browser gets their own language, and keeps it for their emails | `apps/web/src/server/locale.test.ts`, `apps/web/e2e/sign-in.spec.ts` | `scripts/check.sh`; `.github/workflows/e2e.yml` |
| A comment tells only people who may open the project, never its writer, once per person; an email about it goes out once, in the language of the person, and never for what was read, muted, switched off or sent to an unproven address; the link that stops these emails works for one person only; an API key sees no names | `apps/web/src/server/repo/comments.integration.test.ts` on D1 and libSQL, `packages/core/src/comments.test.ts` | `scripts/ci.sh`, `scripts/check.sh` |
| The comment scenario passes in a real browser: a question names a person, who finds it at the bell, answers and closes it; drafts survive changing the string; a muted project is silent; the email opens the thread and its stop link works signed out | `apps/web/e2e/comments.spec.ts`, `apps/web/e2e/sign-in.spec.ts` | `.github/workflows/e2e.yml` |
| Limits count a visitor by the address in the one header the server trusts, and an IPv6 visitor by their network | `apps/web/src/server/client-network.test.ts` | `scripts/check.sh` |
| A tile is never approved and stale, never approved and empty, and its history gains exactly one entry for each action that changes it, for any sequence of saves, approvals and source changes | `packages/core/src/status.property.test.ts` with fast-check, beside the case tests in `status.test.ts` | `scripts/check.sh` |
| No statement binds more than D1's 100 parameters: bulk writes are split by `chunkRows`, and long `IN` lists by `chunkValues` | `apps/web/src/server/db/chunk.test.ts`; 5,000 keys written in one batch in `strings.integration.test.ts` on D1 and libSQL | `scripts/check.sh`, `scripts/ci.sh` |
| A source change, its stale marks and its history are one write; a project or key of one workspace cannot be read or changed from another; coverage and the string list come from the repository, not the client | `apps/web/src/server/repo/{projects,strings}.integration.test.ts` on D1 and libSQL | `scripts/ci.sh` |
| The project scenario passes in a real browser: a developer creates a project, adds and removes a target language; a translator sees no management controls and gets 403 when replaying the developer's request | `apps/web/e2e/project.spec.ts` | `.github/workflows/e2e.yml` |
| Placeholders are read back exactly as written, in `{name}`, `{{name}}` and printf syntax, and a text compared with itself never has a blocking error, for any generated text | `packages/core/src/qa/placeholders.property.test.ts` with fast-check, beside the table tests in `packages/core/src/qa/*.test.ts` | `scripts/check.sh` |
| A translation that drops, renames or adds a placeholder, or whose plural or select syntax cannot be read, cannot be approved: the server runs the checks itself and answers 422, whatever the client sent | `apps/web/src/server/repo/strings.integration.test.ts` on D1 and libSQL | `scripts/ci.sh` |
| The checks for tags, plural forms, numbers, punctuation, brackets, symbols, links, spaces, line breaks and words find each kind of mistake and stay quiet on good translations into Arabic, Chinese, French, German, Japanese, Thai and Vietnamese; a text compared with itself has no finding of a comparing check; a fix removes its finding and adds no other; no text makes a check throw; placeholders and plural syntax can be neither lowered nor ignored | `packages/core/src/qa/pair-checks.property.test.ts` with fast-check, beside the table tests in `packages/core/src/qa/*.test.ts` | `scripts/check.sh` |
| A glossary term and its translations are written together; a term of one project cannot be read or changed from another; only an owner or a developer may change the glossary | `apps/web/src/server/repo/glossary.integration.test.ts` on D1 and libSQL, `apps/web/src/server/authz.test.ts` | `scripts/ci.sh`, `scripts/check.sh` |
| The Glossary scenario passes in a real browser: a developer adds a kept term and a fixed translation, edits and deletes; a translator reads the list with no controls and gets 403 when replaying the developer's request | `apps/web/e2e/glossary.spec.ts` | `.github/workflows/e2e.yml` |
| A promise is awaited, returned or explicitly discarded with `void`; an assertion that returns a promise cannot pass by being forgotten | Biome `noFloatingPromises`, with fixtures in `scripts/lint-rules.test.mjs` | `scripts/check.sh` |
| A file that is parsed and written back is byte-for-byte the same, for flat JSON, nested JSON and Flutter ARB, and for any generated set of keys, texts, metadata, indentation and line endings | `packages/core/src/formats/fixtures.test.ts` on the files in `packages/core/fixtures/`, `packages/core/src/formats/round-trip.property.test.ts` with fast-check | `scripts/check.sh` |
| A broken file is refused with the line and column of the mistake; a repeated key, a key a format cannot hold and a file over 5 MB are refused before anything is written | `packages/core/src/formats/{json-text,json-flat,json-nested,arb,broken-files}.test.ts`, `apps/web/src/server/input.test.ts`, `apps/web/src/server/repo/files.integration.test.ts` | `scripts/check.sh`, `scripts/ci.sh` |
| In each of the 19 file formats, a file merged with the texts it already holds is the same file byte for byte, with its comments, order, indentation, byte order mark and line endings, and a changed text changes only its own lines | `packages/core/src/formats/file-fixtures.test.ts` on `packages/core/fixtures/`, `packages/core/src/formats/file-adapters.property.test.ts` with fast-check | `scripts/check.sh` |
| No file format drops or changes a text in silence: every entry that is written reads back the same, or is named in `losses` with the reason | `packages/core/src/formats/file-adapters.property.test.ts` with fast-check, `packages/core/src/formats/mobile-files.test.ts`, `packages/core/src/formats/text-files.test.ts` | `scripts/check.sh` |
| A plural written in the native form of a format and read back shows the same text for every number, in English, Vietnamese, Polish and Arabic | `packages/core/src/formats/plural-messages.property.test.ts` with fast-check, `packages/core/src/formats/plural-conversion.test.ts` | `scripts/check.sh` |
| XML with a document type or entity declarations is refused; the one exception is the exact, external document type that Apple puts in every `.stringsdict`, which is never fetched | `packages/core/src/formats/broken-files.test.ts`, `packages/core/src/formats/spreadsheets.test.ts` | `scripts/check.sh` |
| A workbook that unpacks to more than 20 MB, holds more than 1,000 files or lies about its sizes is refused before it is read | `packages/core/src/formats/spreadsheets.test.ts` | `scripts/check.sh` |
| A text that a spreadsheet would run as a formula is stored in CSV and XLSX so that it does not run, and reads back as the same text | `packages/core/src/formats/spreadsheets.test.ts` with fast-check | `scripts/check.sh` |
| A project in any of the 19 formats takes its source and translation files and exports the same texts; a file with several languages is previewed as it will be applied, and what a format cannot hold is named | `apps/web/src/server/repo/file-formats.integration.test.ts` on both databases, `apps/web/e2e/formats.spec.ts` | `scripts/ci.sh` |
| `tessera pull` changes a file in place: comments stay, only the texts that differ change, a second pull writes nothing, and each language goes where its format keeps it | `packages/cli/src/commands/formats.test.ts`, `packages/core/src/formats/{file-names,write-languages}.test.ts` | `scripts/check.sh` |
| A file is recognised by its content and its name as the most specific format that fits, and a file that fits none is not recognised | `packages/core/src/formats/detect-files.test.ts` | `scripts/check.sh` |
| Keys such as `__proto__` and `constructor` are keys like others in every file format | `packages/core/src/formats/unsafe-names.test.ts` | `scripts/check.sh` |
| An import previews without writing; applying it is one write; the same file a second time changes nothing; a changed source sends approved translations back to review with history; keys are deleted only when asked; an approved import still runs the checks; an export equals the imported file; 5,000 keys import and export | `apps/web/src/server/repo/files.integration.test.ts` on D1 and libSQL, `packages/core/src/formats/diff.test.ts` | `scripts/ci.sh`, `scripts/check.sh` |
| The Files scenario passes in a real browser: a developer imports a source file, imports it again and sees nothing to import, imports translations, changes one source and sees exactly one change, exports a zip whose files equal the expected ones; a translator has no Files link and gets 403 on the export and when replaying the developer's import | `apps/web/e2e/files.spec.ts` | `.github/workflows/e2e.yml` |
| In the light and in the dark theme, text on pages, buttons, fields, checks and every tile style, on each of the eight language colours and when a status filter dims the tile, has a contrast of at least 4.5:1 with its background | `scripts/check-tile-contrast.mjs` reading `apps/web/src/styles/tokens.css`, tested by `scripts/check-tile-contrast.test.mjs` | `scripts/check.sh` |
| Every design token that a stylesheet reads is set by `tokens.css` or by a component, because a browser drops an undefined one without a message | `scripts/check-style-tokens.mjs`, tested by `scripts/check-style-tokens.test.mjs` | `scripts/check.sh` |
| The interface follows the system theme until a person picks one and remembers the pick; every page fits 1440px and 390px without scrolling sideways in both themes; a language card on the Overview opens the strings that still need work | `apps/web/e2e/appearance.spec.ts` | `.github/workflows/e2e.yml` |
| Text in the web interface comes from `apps/web/src/i18n/en.json` and `vi.json`: no literal text in JSX, in the attributes people read or hear, in option labels, or as a sentence in a component, hook or page; each call passes exactly the values its message names; no catalogue key is unused | `scripts/check-interface-text.mjs`, tested by `scripts/check-interface-text.test.mjs` | `scripts/check.sh` |
| English and Vietnamese have the same keys, and each Vietnamese text keeps the placeholders, plurals and tags of the English one, judged by the product's own checks; a value that is not given is an error in tests | `apps/web/src/i18n/catalogue.test.ts`, `apps/web/src/i18n/text.test.ts` | `scripts/check.sh` |
| The interface language is the one a person chose, else the best match of what the browser asks for, else English; a refusal can be written in each language and the API's own stay English | `apps/web/src/server/locale.test.ts`, `apps/web/src/server/shown-error.test.ts` | `scripts/check.sh` |
| The interface-language scenario passes in a real browser: the sign-in page follows the browser, a person switches to Vietnamese there and in the app, errors from the server are Vietnamese, a reload keeps the language, every page fits 1440px and 390px, and switching back works | `apps/web/e2e/interface-language.spec.ts` | `.github/workflows/e2e.yml` |
| The address of the Strings board is read and written by one model: languages shown, status filter, search and open tile survive a round trip, and unknown values fall back to the defaults | `apps/web/src/components/strings/board-model.test.ts` | `scripts/check.sh` |
| A filtered list of strings still carries the tiles of every project language; one key can be read for a shared link, and not from another workspace or after it is deleted | `apps/web/src/server/repo/strings.integration.test.ts` on D1 and libSQL | `scripts/ci.sh` |
| The Strings scenario passes in a real browser at 1440px: a developer adds a key, saves a draft, cannot approve while a placeholder is missing, approves with the keyboard, filters, hides a language, reopens the same view from its link, edits the source after being told how many approved translations go back to review, and deletes a key | `apps/web/e2e/strings.spec.ts` | `.github/workflows/e2e.yml` |
| The Strings board works at 390px with reduced motion and the keyboard alone: the page never scrolls sideways, the Editor is a drawer, `Esc` returns focus to the tile, a save the server refuses is undone with a message, and a translator cannot edit a language that is not assigned to them | `apps/web/e2e/strings.spec.ts` | `.github/workflows/e2e.yml` |
| A board of 2,000 keys keeps fewer than 40 rows in the page, paints its first page within 1 second on the Node build, and scrolls with at most 5% of frames longer than 50 ms | `apps/web/e2e/strings.spec.ts`, which writes the measured numbers to `scale-measurements.txt` | `.github/workflows/e2e.yml` |
| The Team scenario passes in a real browser on the Node build: an invited translator joins by link, sees no management controls and gets 403 when replaying an owner's request | `apps/web/e2e/team.spec.ts` | `.github/workflows/e2e.yml` |
| An AI draft is saved only after the server's own checks pass: a draft that drops a placeholder or breaks a plural is sent back once with the failed checks, and if it still fails nothing is written. A saved draft is To review with the origin AI and one history entry, never approved | `apps/web/src/server/ai/draft.test.ts` with recorded Claude API responses, `apps/web/src/server/ai/draft-cell.integration.test.ts` on D1 and libSQL | `scripts/check.sh`, `scripts/ci.sh` |
| Another AI vendor gets a text only when the feature is on, a model is named and an owner of the workspace allowed it; a second look that fails, is cut off or breaks a check leaves the draft of Claude; History names the model that had the last word, and tokens are counted for each model | `apps/web/src/server/ai/second-look.integration.test.ts` on D1 and libSQL, `apps/web/src/server/platform/settings.test.ts` | `scripts/ci.sh`, `scripts/check.sh` |
| Every public page has one title, a description, a picture of 1200 by 630 and its Markdown; every link and anchor on it exists; the English and Vietnamese pages have the same sections; no public page takes an address of the app; text from Markdown is escaped | `apps/web/src/server/site/serve.test.ts`, `apps/web/src/server/site/markdown.test.ts` | `scripts/check.sh` |
| Public pages pass in a real browser on the Node build, in light and dark and on a phone: nothing is wider than the screen; without the feature each address answers 404 and `/` is the app | `apps/web/e2e/public-pages.spec.ts` | `.github/workflows/e2e.yml` |
| An outage begins at the first failed check and ends at the first good one; a minute counts once; a late run changes nothing that a later one found; without its database the status page still opens | `apps/status/src/status.test.ts` | `scripts/ci.sh` |
| The status page stays up and tells the truth while the app is stopped, in a real browser | `apps/web/e2e/status.spec.ts` | `.github/workflows/e2e.yml` |
| The Docker image gets every document that the web app shows and the manifest of every package | `scripts/docker-context.test.mjs` | `scripts/check.sh` |
| A newcomer gets each guide email once at most, also when two runs overlap or the mail server fails; people who were invited, have a translation, said no or did not prove their address get none; without the feature no job for them exists; the summary has no text in it | `apps/web/src/server/repo/guide-emails.integration.test.ts` on D1 and libSQL, `apps/web/src/server/platform/settings.test.ts` | `scripts/ci.sh`, `scripts/check.sh` |
| Guide emails pass in a real browser against a mail server on the Node build: both arrive on their day, the link stops them, and a server without the feature sends nothing | `apps/web/e2e/guide-emails.spec.ts` with `apps/web/e2e/own-server.ts` | `.github/workflows/e2e.yml` |
| Without the feature `billing` a write has exactly the statements it had before and the billing tables stay empty | `apps/web/src/server/repo/word-count.integration.test.ts` | `scripts/ci.sh` |
| The counted words equal the stored words after every kind of write, the limit holds when two writes come at once, and a refused write changes nothing | `apps/web/src/server/repo/word-count.integration.test.ts` | `scripts/ci.sh` |
| Late, repeated and reordered events from Polar end in the plan that Polar has; an event without a right signature is refused; credits are added once and a refund takes them back | `apps/web/src/server/billing/sync.integration.test.ts` | `scripts/ci.sh` |
| Nobody is charged twice for one workspace, after it is deleted, or without a way to end the plan they pay for; an account whose end would take a paid workspace with it is not deleted | `apps/web/src/server/billing/sync.integration.test.ts`, `apps/web/src/server/repo/plan.integration.test.ts` | `scripts/ci.sh` |
| At the word limit of a plan AI is not asked for a draft, and a draft that does not fit gives its credit back | `apps/web/src/server/jobs/draft-missing.integration.test.ts` | `scripts/ci.sh` |
| Under `/api/auth` only the return from Google and GitHub is answered, so invitations, seats and deletion go through the guarded functions | `apps/web/src/server/auth-endpoints.ts`, tested by `apps/web/src/server/sign-in.integration.test.ts` | `scripts/ci.sh` |
| Paying, changing and ending a plan pass in a real browser against a stand-in for Polar on the Node build | `apps/web/e2e/billing.spec.ts` with `apps/web/e2e/polar-server.ts` | `.github/workflows/e2e.yml` |
| The second look passes in a real browser on the Node build with the feature on: no request before the consent, the invite page names the company, a developer cannot change the consent, and the draft stays when the other company is down | `apps/web/e2e/second-look.spec.ts` with `apps/web/e2e/optional-features.ts` | `.github/workflows/e2e.yml` |
| AI usage is counted per workspace and calendar month; at the limit no request leaves the server, also when requests arrive at the same moment; a request the Claude API refused is not counted; nothing is sent without a key, over an approved translation, or for a key of another project | `apps/web/src/server/ai/draft-cell.integration.test.ts` on D1 and libSQL, `apps/web/src/server/ai/usage.test.ts` | `scripts/ci.sh`, `scripts/check.sh` |
| Automatic drafts are off until someone turns them on; a job that runs twice, or on two workers at once, drafts and counts a tile once; memory goes first; at the limit no request leaves the server; a draft that fails the checks is asked for again only after the source changes; a text that someone writes meanwhile is kept | `apps/web/src/server/jobs/draft-missing.integration.test.ts` on D1 and libSQL | `scripts/ci.sh` |
| AI reads a text once until it changes, counts it once, and reads nothing at the limit; a failure costs nothing; a text Claude will not read does not stop the others | `apps/web/src/server/ai/proofread.integration.test.ts` on D1 and libSQL | `scripts/ci.sh` |
| What AI reports about a text is kept only when its words stand there and it is a small correction of spelling or grammar, not a name, a term, code or style; it is never shown at a place where those words no longer stand | `packages/core/src/qa/reading.test.ts` | `scripts/check.sh` |
| The automatic scenario passes in a real browser on the Node build against a stand-in Claude server: an imported text is drafted by itself, proofreading waits for a confirmation, its mistake is fixed with one click, and both stop at the monthly limit | `apps/web/e2e/automatic.spec.ts` | `.github/workflows/e2e.yml` |
| A screenshot is a picture by its content, whatever its name or type says; no more than 5 MB of it is read; it is served with its own type, `nosniff` and a policy that runs nothing | `packages/core/src/picture.test.ts`, `apps/web/src/server/screenshots.test.ts` | `scripts/check.sh` |
| A screenshot is out of reach from another project, a key takes ten also when they arrive at the same moment, and no file stays behind a deleted screenshot, key or project or an upload that never ended | `apps/web/src/server/repo/screenshots.integration.test.ts` on D1 with R2 and on libSQL with a directory | `scripts/ci.sh` |
| No screenshot leaves the server until a manager allows it; AI reads each once and counts it once; a note about another text is not believed; one broken picture holds up no other | `apps/web/src/server/jobs/describe-screenshots.integration.test.ts` on D1 and libSQL, `packages/core/src/on-screen.test.ts` | `scripts/ci.sh` |
| The public address shows only approved texts: the last approved one stays when the source changes or the text is edited, and one that was sent back or deleted leaves | `apps/web/src/server/repo/publications.integration.test.ts` on D1 and libSQL | `scripts/ci.sh` |
| A publish that stops halfway leaves the version before whole, two at once make one version, no empty version goes out by itself, and a change that was missed is found within a minute | `apps/web/src/server/repo/publications.integration.test.ts` on D1 with R2 and on libSQL with a directory | `scripts/ci.sh` |
| A published file can be read from any website, runs nothing, answers 304 when it did not change, and is out of reach at an old address; a network that asks too much gets 429 | `apps/web/src/server/live.integration.test.ts`, `apps/web/src/server/platform/read-limit.test.ts` | `scripts/ci.sh` |
| The publishing scenario passes in a real browser: an approved text reaches the address within a minute, another website reads it, a version comes back, and a translator sees none of it | `apps/web/e2e/publishing.spec.ts` | `.github/workflows/e2e.yml` |
| The screenshot scenario passes in a real browser: a developer adds and deletes, a translator only sees, another workspace gets 404 and a stranger 401 | `apps/web/e2e/screenshots.spec.ts` | `.github/workflows/e2e.yml` |
| Text from a project is sent to Claude as data in one JSON document, apart from the instructions; the Claude API key is in no error message and in no status sent to the browser | `apps/web/src/server/ai/{prompt,draft,usage}.test.ts` | `scripts/check.sh` |
| A bulk AI run never has more than three requests in flight, stops starting new ones when asked or when the server refuses, and marks only the rows it touches | `apps/web/src/components/strings/fill-model.test.ts` | `scripts/check.sh` |
| The AI scenario passes in a real browser on the Node build against a stand-in Claude server: five missing tiles become AI draft with at most three requests at once, the counts update, an approved tile offers no AI draft, a draft that drops a placeholder leaves its tile Missing with the reason, the buttons turn off at the monthly limit, and the key never reaches the page | `apps/web/e2e/ai.spec.ts` with `apps/web/e2e/claude-stub.ts` | `.github/workflows/e2e.yml` |
| An API key is shown once and stored only as a SHA-256 hash, compared in constant time; a revoked key is refused at once; the key of one project opens no other project, with the same answer whether or not that project exists; past 120 requests in a minute a key gets 429 with the seconds to wait, also when requests arrive at the same moment | `apps/web/src/server/api-auth.integration.test.ts` on D1 and libSQL, `apps/web/src/server/secret-token.test.ts` | `scripts/ci.sh`, `scripts/check.sh` |
| The API imports, exports and reports status through the same code as the Files page; a dry run writes nothing; a translation imported with a key still passes the checks and has no person in its History | `apps/web/src/server/api-v1.integration.test.ts` on D1 and libSQL | `scripts/ci.sh` |
| A server route called by a program goes through `guardedKeyRoute`, `guardedCallerRoute` or `guardedAgentRoute`, which check the key or connection, the rate limit, the project and the action before the handler runs | `scripts/check-guarded-entry-points.mjs` | `scripts/check.sh` |
| The web app and the CLI share one description of the API's requests and answers | `packages/core/src/api.ts`, used by `apps/web/src/server/api-v1.ts` and `packages/cli/src/client.ts` | `scripts/check.sh` (typecheck) |
| Every route that an API key can call is in the contract with its method and scopes, and the contract has no route that does not exist | `apps/web/src/server/api-contract.test.ts` reading the route files | `scripts/check.sh` |
| The schema of each request, answer and webhook event is the one of its TypeScript type: a member that is added, renamed or left out does not compile | `packages/core/src/api-schemas.ts`, `packages/core/src/webhook-schemas.ts` | `scripts/check.sh` (typecheck) |
| The OpenAPI document is generated from the contract, and everything it points at is in it | `packages/core/src/openapi.test.ts` | `scripts/check.sh` |
| What the API answers fits the published document for every endpoint; a key that may only translate cannot delete keys | `apps/web/src/server/api-surface.integration.test.ts` on D1 and libSQL, `apps/web/e2e/api.spec.ts` over HTTP | `scripts/ci.sh`; `.github/workflows/e2e.yml` |
| An MCP message is answered as its protocol revision says, in both the revisions with a handshake and the one without: versions, headers that differ from the body, notifications, batches, unknown methods | `apps/web/src/server/mcp/protocol.test.ts` | `scripts/check.sh` |
| An agent is offered and can call only the tools of its scopes, does no more than the person it works for, and cannot tell a closed project from one that does not exist; a tool that deletes asks first; every answer fits the schema the tool publishes | `apps/web/src/server/mcp/desk.integration.test.ts` on D1 and libSQL | `scripts/ci.sh` |
| A connection is given only to the exact address an app registered, with PKCE, once per code; a spent refresh token that is used again ends it; a terminal cannot be approved by guessing codes; leaving the workspace ends it for good, also for someone who comes back; an app that is used is not forgotten; a network that is refused does not use up the limit that all share; only hashes of its secrets are stored | `apps/web/src/server/connect/connect.integration.test.ts` on D1 and libSQL, `apps/web/src/server/connect/redirect-address.test.ts` | `scripts/ci.sh` |
| The document of an app is read only over `https`, from a public address, without following a redirect, up to a size limit, and has to name its own address | `apps/web/src/server/connect/client-document.test.ts`, `apps/web/src/server/platform/outbound.test.ts` | `scripts/check.sh` |
| The official MCP client signs in through a real browser, works in both generations of the protocol and is shut out after Disconnect; the pages that give access cannot be framed; a terminal logs in, and a local agent works through it | `apps/web/e2e/agents.spec.ts` | `.github/workflows/e2e.yml` |
| A login is saved in a file only its owner can read (on Windows, with the permissions of the user folder) and never printed; each request of a local agent gets exactly one answer; the prompt for a coding agent names only commands that exist | `packages/cli/src/commands/login.test.ts`, `packages/cli/src/commands/mcp.test.ts` | `scripts/check.sh` |
| A webhook event is stored in the same write as its change; one that is refused twice arrives on the third attempt with the same id; it is signed, names no person, and is given up after five attempts; a receiver that is down is not flooded | `apps/web/src/server/repo/webhooks.integration.test.ts` on D1 and libSQL | `scripts/ci.sh` |
| A webhook is never sent to a private address on a Node server: a name that leads to one is refused after the lookup, the connection goes to the address that was checked, a redirect is not followed, and link-local addresses cannot be allowed | `apps/web/src/server/platform/outbound.test.ts` | `scripts/check.sh` |
| The signing secret of a webhook is stored encrypted, and cannot be opened with another secret or for another purpose | `apps/web/src/server/seal.test.ts` | `scripts/check.sh` |
| The webhook scenario passes in a real browser against a local receiver: the secret is shown once, a change arrives with a signature that can be checked, a message that was not accepted shows in Settings, and a deleted webhook is silent | `apps/web/e2e/webhooks.spec.ts` | `.github/workflows/e2e.yml` |
| The React package reads ICU messages as the reference parser does, for 20,000 random messages; it shows the texts of the app when the address is dead, and does not turn a value into a tag | `packages/react/src/*.test.ts`, project `react` in `vitest.config.ts` | `scripts/check.sh` |
| The React package stays small: what a visitor loads and what editing adds each have a limit | `packages/react/scripts/measure.ts` | `scripts/ci.sh` |
| `packages/react` is MIT and carries its notices, imports nothing from the rest of the repository, and keeps its effects in one file | `scripts/check-licence-notices.mjs`; Biome overrides in `biome.json`, proven by `scripts/lint-rules.test.mjs` | `scripts/check.sh` |
| A text can be changed on the page only from a listed website, by a member of the project, under the same rules as on the board; an address that is not theirs gets the same answer as one that does not exist | `apps/web/src/server/repo/on-page.integration.test.ts` on D1 and libSQL; `apps/web/src/components/on-page/page-request.test.ts` | `scripts/ci.sh`, `scripts/check.sh` |
| The packed React package works in a Next.js app in production: the published texts are in the HTML, a text is edited on the page, the last texts stay when the address is down, and a website that is not listed gets nothing; the script tag works on a plain page | `apps/web/e2e/on-page.spec.ts` | `.github/workflows/e2e.yml` |
| Each `tessera` command does what it says against a local HTTP server: `push --dry-run` writes nothing, `status --fail-under` exits 1 below the threshold, a file that cannot be read stops before any request, a refusal ends with the reason and what to change, and the key is read from the environment and refused in the config file | `packages/cli/src/**/*.test.ts` | `scripts/check.sh`; `.github/workflows/checks.yml` on Linux, Windows and macOS |
| `packages/cli` may import Node built-ins; only its entry file reads the environment and writes to the console; like `packages/core` it cannot import from an app | Biome overrides in `biome.json`, proven by `scripts/lint-rules.test.mjs` | `scripts/check.sh` |
| The CLI package carries the licence of the repository, and its bundle builds | `scripts/check.sh` compares `packages/cli/LICENSE` with `LICENSE`; `scripts/ci.sh` runs the CLI build | `scripts/check.sh`, `scripts/ci.sh` |
| The sync scenario passes with the built `tessera` command and a real browser on the Node build: a developer creates a key and sees it once, a translator sees no keys, push, pull and status work, a second pull changes only the edited line, another project's key is refused, the 121st request in a minute gets 429, and a revoked key stops at once | `apps/web/e2e/cli.spec.ts` | `.github/workflows/e2e.yml` |
| Every `npx tessera` line in `docs/cli.md` runs against the server | `apps/web/e2e/cli.spec.ts` | `.github/workflows/e2e.yml` |
| The Node server copies a database that holds data before it applies a pending migration, and copies nothing for a new or up-to-date database; the copy opens with the data it had | `apps/web/src/server/platform/sqlite-backup.test.ts` | `scripts/check.sh` |
| The backup command copies the database of a running server, never overwrites a backup, and says what to change when the database is not a file | `apps/web/src/server/platform/sqlite-backup.test.ts` runs `apps/web/scripts/backup-sqlite.ts` | `scripts/check.sh` |
| A deploy to Cloudflare exports the D1 database before it applies migrations; when the export fails nothing is migrated or deployed | `apps/web/scripts/deploy-workers.test.sh` | `scripts/check.sh` |
| A D1 export can be restored: every table is created before any row is inserted, and a semicolon or SQL inside a value moves nothing | `scripts/order-d1-export.test.mjs` | `scripts/check.sh` |
| The licence is named wherever a person gets the product: every `package.json`, the label and `LICENSE` file of the Docker image, the CLI package's files, and the README, self-hosting and CLI documents | `scripts/check-licence-notices.mjs` | `scripts/check.sh` |
| The packed CLI contains `LICENSE` | `npm pack --dry-run` in `scripts/ci.sh` | `scripts/ci.sh` |
| The Docker image passes the same browser scenarios as the Node and Workers builds, started with `docker compose` as `docs/self-hosting.md` describes | job `container` in `.github/workflows/e2e.yml` | every push and pull request |
| A released image starts, becomes healthy, and carries the licence label and file before it is pushed | `.github/workflows/release.yml` | every `v*` tag |
| The invite page says what AI draft sends to the Claude API when the server has it on | `apps/web/e2e/team.spec.ts` | `.github/workflows/e2e.yml` |
| A pull request shows its evidence: the output of `scripts/ci.sh`, and screenshots for a visible change | `.github/pull_request_template.md` | Review |

The boundary rules apply to `apps/web/src/**` and `packages/**`. Configuration
files and `apps/web/scripts/` are outside them. In `biome.json`, an override
that sets `noRestrictedImports` replaces the restrictions of that rule for its
directory, so each override restates every restriction that still applies
there. `scripts/lint-rules.test.mjs` places each fixture in each directory to
prove the combinations.

## Database rules

The same Drizzle schema and the same migration files serve Cloudflare D1 and
libSQL. Four rules keep that true:

- **No `db.transaction()`.** D1 rejects `BEGIN`. Several statements are
  written atomically with `db.batch([...])`. A function that uses a
  transaction passes on libSQL and fails on D1, which is why every repository
  test runs on both drivers.
- **One migration tool per database.** D1 is migrated only with
  `wrangler d1 migrations apply`; libSQL is migrated only by the Drizzle
  migrator when the Node server starts. The two tools keep separate tracking
  tables, so they are never mixed on one database.
- **Migrations only add tables or columns.** D1 always enforces foreign keys,
  so a migration that rebuilds a table can cascade-delete child rows.
- **At most 100 bound parameters per statement.** That is D1's limit. A bulk
  insert goes through `chunkRows` in `apps/web/src/server/db/chunk.ts`, which
  puts `floor(100 / columns)` rows in each statement, and all statements go in
  one `db.batch()`. A project has at most 60 target languages so that a list
  filtered by language stays under the limit.
- **Drizzle is pinned.** `drizzle-orm` and `drizzle-kit` are exact versions
  in `apps/web/package.json` and change together.

## Two tiers

`sh scripts/check.sh` is the fast tier: repository hygiene, formatting, lint,
types, the comment check and unit tests. The `pre-commit` and `pre-push` hooks
run it. If it takes more than 60 seconds on a developer machine, its slowest
step moves to the full tier.

`sh scripts/ci.sh` is the full tier and the whole pipeline: the fast tier, the
dependency licence check, the build for both targets, the repository tests on
both database drivers, and the commit policy over a range of commits.
Without arguments the range is every commit not yet on a remote. The GitHub
workflow calls the same script with the range of the push or pull request, so
there is one definition of CI. Run it by hand before pushing a large change.

The `pre-push` hook does not run the full tier. It checks the commit policy
for exactly the commits being pushed, then runs the fast tier, and stops the
push when either fails. Hooks can be skipped with `--no-verify`; the GitHub
workflow then fails instead.

The browser tests are a separate workflow, `.github/workflows/e2e.yml`: it
builds for Node, runs `pnpm --filter @tessera/web run e2e` and keeps the
screenshots as an artifact. `pnpm --filter @tessera/web run e2e:workers` runs
the same scenarios against the local Workers build with D1. The scenarios
share one database and run in order: Team, project, Glossary, Files, then
Strings.

The local run uses the working tree and the shell on your machine. GitHub runs
a clean checkout on Ubuntu, so it remains the final word.

## Pending

| Principle from the talk | Planned enforcement | Becomes possible when |
|---|---|---|
| Every correction becomes a check | A new row in the table above for each one | Ongoing |
| Repeated agent workflows become small tested CLIs | Scripts under `scripts/` with a test beside each | Ongoing |
| Measure outcomes, not volume | Revert rate tracked per month | After the first release |
| The deployed Worker passes the browser scenarios | job `staging` in `.github/workflows/e2e.yml`, started by hand with the staging address | When a staging Worker exists; it needs an empty database for each run |

## Adding a gate

1. Write the check so that it exits non-zero on violation.
2. Make the failure message name the root-cause fix, not a local workaround.
3. Add a fixture it rejects and a test that proves it, beside the check.
4. Call it from `scripts/check.sh`, or from `scripts/ci.sh` when it is slow.
5. Move its row from "Pending" to "Enforced now".

## Tool settings

`.claude/settings.json` turns off Claude Code's commit and pull request
attribution so the hook is a backstop, not the first line of defence. Other
tools keep this setting in user-level configuration; the hooks and CI cover
them.
