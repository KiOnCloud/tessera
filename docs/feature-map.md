# Feature map

The product described from the user's side. These names are the shared
vocabulary: use them for routes, components, tables, tests and commit scopes.
Built so far: accounts, workspaces, Team, projects with their target languages,
the Glossary, Files, the Strings board with its Editor and History, comments and
notifications, tags,
actions on many keys with Undo, the Trash, AI draft,
API keys with an HTTP API, webhooks, the CLI and a server for AI agents.
[self-hosting.md](self-hosting.md) and
[deploy-cloudflare.md](deploy-cloudflare.md) describe the two ways it runs.

## People

| Role | Can do |
|---|---|
| Owner | Everything, including managing members |
| Developer | Projects, keys, files, API keys, glossary |
| Translator | Edit and approve translations in the languages assigned to them |

An owner and a developer may also edit and approve translations in every
language of a project.

A role applies to every project of the workspace. An owner can instead limit a
member, or an invitation, to chosen projects, with one permission in each. Each
permission includes the ones above it. An owner is never limited.

| Permission | What it allows in a project |
|---|---|
| View | See the strings, the glossary, the checks and the coverage |
| Translate | Write translations, in every language or only in those listed |
| Translate and review | Also approve them |
| Edit keys and files | Also change keys and the glossary, and import and export files, in every language |
| Manage | Also change the project's settings, its API keys, its webhooks and its public addresses |

A project a member may not open does not appear for them, and its address
answers as if it did not exist. Translation memory shared between projects
leaves out the projects they may not open. A project they create opens for them
with the permission to manage it; only an owner deletes a project.

## Vocabulary

| Term | Meaning |
|---|---|
| Workspace | One company or team. All data belongs to a workspace. |
| Member | A person in a workspace, with one role and, for a translator, assigned languages |
| Permission | What a member limited to chosen projects may do in one of them |
| Invitation | An offer for one email address to join a workspace with a role, languages and, if limited, chosen projects |
| Invite link | The link that accepts an invitation. It works once, expires after 7 days, and only its hash is stored |
| Project | One software product: a source language and its target languages |
| Key | A named string in the product, such as `checkout.pay` |
| Namespace | One translation file of a project, such as `checkout`. A key name is unique in its namespace. A project starts with one, `default` |
| Source | The text of a key in the source language |
| Context | A note telling translators where the string appears |
| Placeholder | A variable inside a string, such as `{amount}` |
| Translation | The text of one key in one target language |
| Tile | One translation as shown on the board: a key in a language |
| Missing | A tile with no translation |
| To review | A tile with a translation nobody has approved |
| Approved | A tile a permitted person has approved |
| Stale | A translation written before the source last changed |
| Origin | Where a translation came from: a person, AI, an import, or memory |
| Hosted service | Tessera run by KiOnCloud on Cloudflare, where sign-up is by invitation |
| Self-hosted instance | Tessera run by someone else from the Docker image, for noncommercial use |
| Glossary term | A word or phrase with a rule: keep it as it is, or use a fixed translation in each language |
| Tag | A short label on a key, such as `ios` or `release-2`, for grouping and filtering. Upper and lower case count as the same tag |
| Action | One change to many keys or tiles at once. It is recorded as one operation and can be undone as one |
| Translation memory | The approved translations of a project and the entries of imported TMX files, looked up by source text |
| Trash | The keys of a project deleted in the last 30 days, with their translations |
| Job | Work the server does in the background, tried up to five times |
| Feature | An optional part of Tessera that the operator turns on with `FEATURES` |
| Check | A rule a translation is tested against. An error blocks approval; a warning does not |
| Coverage | The share of a language's keys that are approved |
| API key | A secret that lets a program act on one project within its scopes |
| Scope | What an API key or a connection may do: `read`, `write` or `translate` |
| Connection | What lets an app or a terminal work as one person in one workspace, within its scopes, until that person disconnects it |
| Connected app | The app or terminal of a connection, as the account page lists it |
| Login | The connection of a terminal, made with `tessera login` |
| Agent | An AI program that works with Tessera through its MCP address |
| Webhook | An address that Tessera tells about changes in one project, with the events it wants and a signing secret |
| Event | Something that happened in a project, such as `translation.updated` |
| Delivery | One event on its way to one webhook, with its attempts and the outcome |
| Publication | A public address that apps read the texts of a project from, with its settings and its versions |
| Version | The files that stood at a publication at one time, as one whole |
| Live version | The version that the address shows now |
| Interface language | The language of the web app itself, English or Vietnamese. It is not a language of a project |

## Features

| Area | What the user does |
|---|---|
| Strings board | Sees every key with one tile per language, filters by status, searches, shows or hides languages |
| Editor | Opens a tile, reads the source and context, writes a translation, sees checks update while typing, saves a draft or approves |
| History | Sees who changed a translation and when |
| Actions | Selects keys on the Strings board and approves, sends back to review, clears or fills their tiles; an owner or developer also tags and deletes keys |
| Activity | Sees the actions of the last 24 hours and undoes them; an owner or developer restores deleted keys from the Trash or deletes them for good |
| Account | Changes their name and deletes their account |
| Files | An owner or developer imports a source or translation file after a preview of what will change, and exports one language or all languages as a zip |
| Checks | Sees what the checks found in every language, fixes or ignores a finding, and, as an owner or developer, sets what is an error, a warning or off |
| Glossary | An owner or developer adds, edits and deletes terms; everyone reads them. A term found in a source text is underlined on the board and in the Editor |
| Translation memory | Sees what was approved for similar texts in the Editor and uses it with one click. New keys with the very same text are filled for review. An owner or developer imports and exports TMX files and lets projects share |
| Read with AI | On the Checks page, lets Claude read translations for spelling and grammar after saying how many |
| Screenshots | An owner or developer adds pictures of the screens where a text appears; everyone sees them in the Editor. AI may look at them when the project allows it |
| Publishing | A person who manages a project adds a public address that apps read its texts from. Who may edit the project publishes now and goes back to an earlier version |
| Editing on the page | A person who may edit the project holds Alt on a listed website, clicks a text and changes it in a window of Tessera. A person who manages the project lists the websites |
| AI draft | Asks Claude for a first draft of one tile from the Editor, or of every missing tile from the Strings board; each draft still needs a person to approve it. A project can draft its new texts by itself. Settings shows the model, this month's usage and the limit |
| Second look | A model of another company, or a larger one of Claude, reads each AI draft and may change it before it is saved. Off until the operator names a model and an owner of the workspace allows it |
| Account | Signs up through an invite link (or an allow-listed email, or as the first person on a new server), signs in with a password, a code by email, Google or GitHub, resets a forgotten password by email, chooses and removes their ways to sign in |
| Public pages | With the optional feature `public-pages`: a visitor reads what Tessera does, which files it takes and its documentation before signing in, in English or Vietnamese (the documentation is in English) |
| Status page | A separate small service that checks Tessera from outside each minute and shows what works, the last 90 days, and past outages |
| Outage | The time from the first failed check of a part to the next good one |
| Guide email | With the optional feature `guide-emails`: a newcomer without texts, or without a translation, gets one email that shows the next step, at most two in all, and can stop them. The operator gets a summary each day |
| Plan | With the optional feature `billing`: what a workspace may hold, as words, AI credits for a month and seats. Each workspace has the free one until an owner buys another on the Plan page |
| AI credit | One draft, one text read by AI or one screenshot described. The credits of the plan go first, then the bought ones |
| Seat | A place for one person in a plan. Members and open invitations take one each |
| Theme | Sees the interface in the light or dark theme of their system, or picks the other one in the top bar; the browser remembers the pick |
| Interface language | Reads the web app in the language of their browser, English or Vietnamese, or picks the other one in the top bar or on the sign-in page; the browser and the account remember the pick, and emails to the person use it. The API and the CLI always answer in English |
| Workspaces | Creates a workspace and switches between the workspaces they belong to |
| Projects | Creates a project with a source language and a file format, renames it, adds and removes target languages, sees coverage per language. Removing a language hides its translations; adding it again brings them back |
| Team | Invites members by link or email, assigns roles and languages, limits a member to chosen projects, renews or cancels invitations, removes members |
| API keys | A person who manages a project creates a named key for it in its Settings, chooses its scopes, sees it once, and revokes it |
| API | A program reads and changes keys, translations, tags, glossary, memory, checks, comments and files of one project, and undoes its changes to many strings |
| Webhooks | A person who manages a project adds an address and chooses the events, sees the signing secret once, sends a test, sees what was delivered, sends again, turns it off or deletes it |
| Connected apps | Approves an app or a terminal in the browser, chooses its workspace and scopes, sees on the account page when it was last used, and disconnects it |
| AI agents | Gives an AI agent the address in the project's Settings; the agent reads, translates, checks and comments with the rights of that person |
| CLI | Runs `tessera` in a repository to push the source file, pull translations, and check coverage in a pipeline |

## Signing in

| Way | When it is there | What it proves |
|---|---|---|
| Password | Always | Nothing about the address. A new account needs the invite link |
| Code by email | The server sends email | The person reads the mail of the address |
| Google, GitHub | The server has a client for them | The provider has verified the address |

Who may have an account is one rule for every way: the first person, an
allow-listed email, anyone when sign-up is open, and a person with an open
invitation. A code or a provider proves the address, so an open invitation to it
is enough without the link.

A code has 6 digits, works once, in the browser that asked for it, for 10
minutes and five tries. Asking answers the same for every address, whether it
has an account or not.

An account made with a password may use the address of someone else. So the
first code into such an account asks whether its other ways in are yours, and
can remove them. Google and GitHub open an existing account only after its
address was proven, or after the person connected them under Your account. A
password reset proves the address too, and removes accounts connected before.

## Strings board

The first page of a project. Each row is a key: a source card with the key
name, the source text and the context, then one tile for each language shown.
A placeholder is drawn as a chip and a glossary term is underlined.

| Tile label | Meaning |
|---|---|
| Missing | No translation yet |
| Edited · name | To review, last written by that person |
| Imported | To review, came from a file |
| From memory | To review, the same text was approved before |
| AI draft | To review, written by AI |
| Source changed | To review and Stale |
| Approved | Approved |

A translator first sees the languages assigned to them; everyone else sees the
first four. The languages shown, the status filter, the search text, the tag
filter and the open tile are in the address, so a link reopens the same view. The numbers in
the title and in the filter count the tiles of the languages shown. A status
filter keeps the rows that have such a tile in a language shown, and dims the
other tiles of those rows.

The Editor opens beside the board, or as a drawer over it on a narrow screen.
Save draft stores the text as To review. Approve is off while a check with the
level Error fails, and for a language the person may not translate. Approve and
next moves to the next To review tile the person may translate. `Ctrl+Enter`
(`⌘+Enter`) approves, `Esc` closes and returns focus to the tile. A change shows
at once and is undone, with a message, if the server refuses it.

An owner or a developer adds a key with New key, and edits the source text,
the context and the length limit, or deletes the key, from Edit source in the
Editor. Before saving a changed source text the dialog says how many approved
translations go back to To review.

## Comments and notifications

| Term | Meaning |
|---|---|
| Comment | A text about a string, in one language or about the string itself |
| Thread | A first comment and the answers to it. It is open or closed |
| Mention | `@` and the name of a member in a comment |
| Notification | One line at the bell: a mention, an answer, or a new thread |
| Bell | The button that shows the notifications and the texts waiting for a person |

Comments are in the Editor, below the checks. Everyone who may see a project
reads and writes them. People change and delete their own; whoever manages the
project deletes any. A thread is closed by the person who began it or by whoever
may change the text it is about, and an answer opens it again. A tile and a
source card count their open threads, and "Open comments" filters the board.

| What happened | Who is told | Email |
|---|---|---|
| A comment names a person | That person | Yes |
| An answer in a thread | Everyone who wrote in it | Yes |
| A new thread | The people who can edit the project, and the last writer of that translation | No |

Nobody hears of their own comments, of a project they muted, or of a project
they may not open. The Editor says so when a comment names a member without
access, or a name that two people share. A name is stored as the person, so a
changed name shows everywhere, and a deleted account shows as "Former member".

An email goes out after a minute, so that comments written together arrive
together and what was read at the bell is left out. It needs a server that sends
email and a proven address, and one person gets at most 30 a day. Under Your
account a person turns these emails off and mutes projects; the link in each
email turns them off without signing in. Notifications are kept for 90 days.

An API key may read comments with `read`, and write, close and reopen with
`write` or `translate`. Its comments carry its name. It sees people as "someone"
and an `@name` it writes stays text.

## Actions on many keys

The checkbox on a source card selects its key, up to 500 keys; Select every
match selects every key that the search, the tags and the status filter match,
on any page. An action on tiles changes the languages shown that the person
may translate and, with a status filter, only the tiles with that status.

| Action | Who | What it does |
|---|---|---|
| Approve | Anyone, in their languages | Approves each translation. One that fails an Error check stays in review |
| Back to review | Anyone, in their languages | Sends approved translations back to To review |
| Copy source | Anyone, in their languages | Puts the source text into Missing tiles as To review |
| Fix | Anyone, in their languages | Corrects the findings that have one right answer. A corrected translation is To review |
| Fill from memory | Anyone, in their languages | Puts the approved translation of the very same source text into Missing tiles as To review |
| Clear | Anyone, in their languages | Removes the translations. History shows Cleared |
| Add tags, Remove tags | Owner, developer | Changes the tags of the keys, up to 20 on a key and 500 in a project |
| Move | Owner, developer | Puts the keys into another namespace with their translations. A key whose name is taken there, also by a deleted key, stays where it is |
| Delete keys | Owner, developer | Moves the keys to the Trash |

Before an action on tiles or a deletion runs, a dialog says how many items
change and how many are skipped, and why. Afterwards a message offers Undo. An
AI run counts as one action too. Undo works for 24 hours, from the message or
from Activity: for the person who acted, and for an owner or a developer. It
gives back the text, status, author and tags from before, and leaves alone
every item that changed since.

The tag filter takes tags separated by commas and keeps the keys that have any
of them. `release-*` stands for every tag that starts with `release-`, and a
leading hyphen leaves out the keys with that tag, as in `ios, -old`.

## Screenshots

A key holds up to ten screenshots of the screens where its text appears: PNG,
JPEG, WebP or GIF, up to 5 MB each. The Editor shows them under the source text
to everyone who can open the project; who may edit the project adds and deletes
them there, with `tessera shot` or over the API. What a file is, is decided by
its content and not by its name. A deleted screenshot is gone at once. One of a
key in the Trash comes back with the key, and goes with it for good.

**Show screenshots to AI** in the project's Settings is off until someone who may
manage the project turns it on, because a screenshot can show customer data.
Claude then reads each screenshot once, within about a minute, and writes one or
two sentences about what the text means on that screen. They stand under the
screenshot for translators and go into every AI draft of the key, in all
languages, from its two newest screenshots. Each reading counts as one towards
the monthly limit. Nothing is written when the text is not on the screenshot;
it is looked for again after the source text changes. A screenshot with a side
of more than 8,000 pixels is not read.

## Publishing

A publication is an address such as `https://tessera.example.org/live/…/vi.json`
from which an app reads its texts while it runs, so that a corrected text needs
no new release. Anyone who has the address can read it, without a key. It cannot
be guessed, and **New address** ends the old one at once. Do not put a text
there that the public must not see.

The address holds one file for each language, the source included, in the format
that was chosen. Keys of the namespace `default` are in `vi.json`, those of
another namespace `shop` in `shop/vi.json`. `index.json` lists the files with the
number of the version. A publication can take only some languages, namespaces or
tags. A format that keeps every language in one file cannot be published. A key
without a text in a language is left out of its file, so the app can fall back
to the source.

**Only approved texts go out** unless the publication includes unapproved ones.
When the source text changes, or someone edits an approved translation, the text
that was approved last stays until the new one is approved. When a reviewer
sends an approved translation back to review, or clears it, it leaves the address.

A change goes out by itself a few seconds after the last one, and no later than
about 15 seconds while changes go on. What was missed is found within a minute.
A publication that does not publish by itself waits for **Publish now**. A
change that would leave no text at all never goes out by itself.

Publishing makes a version: every file is stored first, and then the address
turns to all of them in one step. A publish that stops halfway changes nothing.
The last 50 versions are kept, each for 90 days after the next one. **Go back to
this** shows an earlier one; changes then wait until someone publishes.

An app that read a file asks again after 15 seconds at the earliest, and gets it
again only when it changed. One network may ask 1,200 times a minute. A project
has up to ten publications, each with up to 400 files.

A **website** is the beginning of an address, such as `https://www.example.com`,
from which texts of the project may be edited on the page. Only `https` counts,
and `http` on your own computer. A project has up to 20. Texts can be read from
any website; the list is about changing them. [react.md](react.md) says how an app
shows the texts.

## Deleting

| What | Who | What happens |
|---|---|---|
| A project | Owner, after typing its name | It disappears and its API keys, webhooks and public addresses stop at once. A job then deletes everything in it |
| A workspace | Owner, after typing its name | Every member loses it at once. A job then deletes its projects |
| An account | The person, with their password, or within 15 minutes of signing in when they have none | They are signed out and removed everywhere. Workspaces where they are the only member are deleted. Translations stay, without their name. The only owner of a workspace with other members first makes another member an owner or deletes the workspace |

Keys stay in the Trash for 30 days and are then deleted for good.

## Translation memory

The memory holds every approved translation that is not Stale, and the entries
of imported TMX files. Nothing has to be saved to it by hand.

| Use | What happens |
|---|---|
| Suggestions | The Editor lists up to five approved translations of texts that are at least half the same, the closest first, with the share in percent and the project and key, or the file, they came from. Use puts one into the draft |
| Filling | A key that is added or whose source text changes gets the approved translation of the very same text as To review, with the origin memory. It is off in a project that turned Fill new keys from memory off. When two approved translations of that text differ, or it fails an Error check, nothing is filled |
| AI draft | A tile that is Missing or Stale gets the remembered text first. No request is sent and no AI draft is counted. A second draft asks Claude |

A fill is one action: it shows in Activity and can be undone. A fill started by
a push with an API key shows no person as its author.

Projects of one workspace with the same source language see each other's
translations only when **both** turned on Share with other projects. It is off
by default.

A TMX file holds up to 10,000 translations and 5 MB. A language such as
`vi-VN` counts as `vi` when the project has only that. Entries without the
source language, in a language the project does not have, without text, or with
the content of a placeholder missing are left out, and the message counts them.
Importing a file again replaces the entries with the same source text; Forget
removes the entries a file brought.

## AI draft

AI draft is on when the server has a Claude API key; without one its buttons
are hidden and the project's Settings says why. A person may draft only in a
language they may translate.

| Control | Where | What it does |
|---|---|---|
| Draft N missing with AI | Strings board toolbar | Drafts the missing tiles of the languages shown, three at a time, up to 500 in one run. N is the number this click will draft. Stop ends the run after the requests in flight |
| Draft with AI | Editor | Drafts the open tile, replacing a text that is still To review. Not offered on an approved tile |

A tile shows Drafting… while its request runs. The draft is saved as To review
with the origin AI, so the tile reads AI draft and History says who asked for
it. The server runs the checks on every draft: one that fails a check with the
level Error, or is longer than the length limit, is sent back to Claude once
with the failed checks. If it still fails an Error check it is not saved: the
tile stays Missing and shows the reason. A draft that is only too long is kept,
with its warning, for the reviewer.

With the source text Claude receives its context, the glossary terms it
contains, the description of the product and the note for the language from
Settings, up to eight keys with a similar name and their approved translations,
the three closest translations from memory (the newest approved ones when none
is close), and, for a Stale tile, the earlier source and translation.

Each request for a draft counts as one AI draft for the workspace in that
calendar month (UTC), whether or not the draft was saved; a request the Claude
API refused or could not answer is not counted. At the monthly limit the
buttons are off and say so until the 1st.

### Second look

With the optional feature `ai-vendors`, another model reads each AI draft that
passed the checks, with everything that Claude received for it. It gives the draft
back or changes it, and the checks run again. When it does not answer, refuses, or
writes something that fails an Error check or is too long, the draft of Claude is
saved. History names the model whose text was saved, also without this feature.

The operator names the models, and an owner of the workspace allows them under AI
drafts in Settings. The choice counts for every project of the workspace. Settings
and the invite page name the companies. Reading with AI and screenshots stay with
Claude.

### Automatic drafts

**Draft new texts automatically** in the project's Settings is off until
someone who may manage the project turns it on. From then on every missing tile
of the project is filled from memory or drafted by AI: within about a minute
after a key or a language is added or a file is imported, and within about ten
minutes after a key is restored, its source text changes or the limit starts
again. Each draft is To review with the origin AI, has no author,
and counts towards the limit like any other. It never replaces a text that
someone wrote in the meantime. A draft that fails an Error check is not asked
for again until the source text changes; Settings says how many there are. When
the limit stops the drafts, Settings says that too.

### Read with AI

The Checks page offers to let Claude read the translations for spelling and
grammar. It first says how many texts it will read and waits for a
confirmation; each text counts as one towards the same monthly limit. What it
finds becomes a finding of the check Spelling or Grammar, which starts as a
warning and can be fixed, ignored, or given another level like the others.

A text is read once and again only after it changed. Each branch of a plural is
read as a sentence of its own, and a grammar mistake that only some branches
have is shown without a correction. The server drops what Claude reports about
words that are not in the text, names, glossary terms, placeholders, capital
letters or style.

## API keys and the CLI

An API key belongs to one project. It is shown once, when it is created; after
that the project's Settings lists its name, its first characters, when it was
created, by whom, and when it was last used. Only a hash of the key is stored.
Revoking a key stops it at once. A key keeps working after the person who
created it leaves. A key may make 120 requests a minute.

| Scope | What the key may do |
|---|---|
| `read` | Read everything the API offers, and export files and the translation memory |
| `write` | Change everything the API offers: keys, translations, tags, files, glossary, memory, ignored findings and comments |
| `translate` | Import, write and approve translations and write comments, and nothing else |

| Command | What it does |
|---|---|
| `tessera login` | Makes a connection for this terminal after the person approves it in the browser; `tessera logout` ends it |
| `tessera init` | Writes `tessera.config.json`: the server, the project, the source file, the format and where each language's file goes. It can list several files, each with its namespace |
| `tessera push` | Sends the source file. `--dry-run` lists new, changed and removed keys and writes nothing; `--delete-removed` deletes keys that left the file |
| `tessera pull` | Writes the file of every target language, changing only the texts that differ. `--approved-only` leaves out translations in review |
| `tessera check` | Lists the findings of the checks. Exits with 1 on an error; `--fail-on warning` and `--fail-on never` change that |
| `tessera memory` | `export` writes the translation memory as TMX, `import <file>` adds a TMX file to it |
| `tessera inbox` | Shows the notifications of the person who logged in |
| `tessera mcp` | Passes the messages of a local AI agent on to the server |
| `tessera status` | Shows coverage per language. `--fail-under <percent>` exits with 1 below that share of approved keys |

The key is read from the `TESSERA_API_KEY` environment variable and is never
written to the config file. A translation imported with a key has the origin
Import and no person in its History. [cli.md](cli.md) has the commands, a
GitHub Actions example. [api.md](api.md) describes the HTTP API. AI draft is
not part of it.

## Connections

A person approves each connection in the browser and can have up to 50. The page
that asks names the app, says where approving leads and warns against approving
something the person did not start. A terminal shows a code that has to match.

A connection belongs to one person and one workspace. Each request is checked
against the rights the person has at that moment and against the scopes they
chose, so a connection never does more than either. It ends when the person
disconnects it, leaves the workspace or deletes their account, and after 30 days
without use, or 90 for a terminal. Changes made through it are changes of that
person. Only hashes of its secrets are stored. [mcp.md](mcp.md) describes the
tools of an agent.

## Webhooks

A project has up to 10 webhooks. An event is stored in the same write as the
change it tells of, so no change is missed, and a job sends it. A delivery that
is not accepted is tried up to five times within a day. Deliveries are kept for
seven days. A change to many strings is one event, or a few for a large one.

A message holds keys and texts, says whether a person, an API key or an
automatic draft made the change, and names nobody. It is signed with the secret of the webhook, which is
stored encrypted with the secret of the server: after `BETTER_AUTH_SECRET`
changes, each webhook has to be made again. A webhook keeps working after the
person who added it leaves. [api.md](api.md#webhooks) says what a receiver has
to do.

## Checks

| Check | Level | Passes when |
|---|---|---|
| Placeholders | Error, fixed | The translation has the same placeholders as the source, in any order |
| Plural and select | Error, fixed | The source has a plural or select, and the translation's syntax can be read. A language may use fewer or more plural forms than the source |
| Broken tags | Error | Every tag is opened, closed and nested correctly |
| Impossible plural forms | Error | No plural branch has a name that the language never uses |
| Length | Warning | The translation is within the key's character limit, counted as a reader sees characters |
| Edge spaces | Warning | Leading and trailing spaces match the source |
| Glossary | Warning | Each term found in the source is kept, or translated as the glossary says |
| Tags | Warning | The translation has the same tags as the source |
| Missing plural forms, Empty branches, Placeholders in branches | Warning | Each plural or select has the branches the language needs, with text and placeholders in them |
| Placeholder order | Warning | Placeholders without a number, such as `%s`, keep the order of the source |
| Numbers, Symbols, Links and emails | Warning | What is in the source is in the translation, written as the language writes it |
| Punctuation, Brackets, Spacing, Line breaks | Warning | The signs, spaces and lines match the source, as the language writes them |
| First letter, All capitals, Repeated words | Warning | The letters follow the source, and no word stands twice by mistake |
| Untranslated, Much longer | Warning | The translation is not the source itself, nor several times as long |
| Spelling, Grammar | Warning | AI found no mistake when it [read the translation](#read-with-ai) |

An owner or a developer sets each level on the Checks page: Error, Warning or
Off, for the project and differently for a language. The two marked as fixed
cannot be changed. A stricter level never takes an approval back; the Checks
page lists the approved translations it finds.

| Action | Who | What it does |
|---|---|---|
| Fix | Anyone, in their languages | Corrects a finding that has one right answer, such as a doubled space. An approved translation goes back to To review. Fix all corrects every listed finding of one check, and can be undone |
| Ignore | Anyone, in their languages; an error only an owner or a developer | Leaves out this finding of this translation. A different finding of the same check is still reported. Report again takes it back |

A project's file format decides what counts as a placeholder. Flutter ARB
reads `{name}`. The other formats read `{{name}}`, `{name}`, `{0}` and printf
(`%s`, `%1$s`, `%lld`). A term matches whole words, except in scripts written without
spaces, such as Japanese, Chinese and Thai, where it matches anywhere.

## File formats

Tessera reads and writes 19 formats, up to 5 MB a file:

| For | Formats |
|---|---|
| Web | Flat JSON, nested JSON, i18next JSON, YAML, flat YAML, Rails YAML |
| Apps | Flutter ARB, Android and Compose `strings.xml`, iOS `.strings` and `.stringsdict`, Xcode String Catalog, Xcode XLIFF export |
| Servers and desktop | .NET `.resx`, Java `.properties`, gettext PO |
| Translators and everyone else | XLIFF 1.2, CSV, Excel workbook |

The format is read from the file and can be corrected before the preview. A
broken file is refused with the line and column of the mistake. A text that a
format cannot hold, or that reads back differently, is named with the reason:
before an import in the preview, before an export on the page, and as a
warning of the CLI. The plurals of a format, such as `<plurals>` in Android,
become one text with plural forms, `{count, plural, …}`, and go back as the
format writes them.

CSV, Excel, String Catalog, XLIFF and Rails files can hold several languages.
An import of "every language in this file" takes the source and the
translations of each language the project has, and names the others. Any
project can export any format; its own is the one chosen first.

An exported JSON or ARB file keeps the key order, indentation, line endings and metadata of
the last source file that was imported, so exporting what was imported gives
the same bytes. A key added on the web goes after the keys of that file. In
nested JSON a dot in a key name separates groups. In ARB the `description` of
`@key` is the Context; the other attributes of `@key` are kept as they are.
The other formats are exported as a new file; `tessera pull` changes the file
in the repository in place and keeps its comments and order.

| Import of | What happens |
|---|---|
| A source file | New keys are added. A changed source text marks its translations Stale and sends approved ones back to To review. Keys that are not in the file stay, unless the person ticks the box to delete them |
| A translation file | Imported as To review or as Approved. An approved import still runs the checks: a translation that fails one is imported as To review. Keys the project does not have and empty texts are skipped |

A project can hold several files, each in its own namespace. An import goes into
the namespace the person names, and a name that is not in use yet starts a new
one. Keys that are not in the file are compared only within that namespace, and
each namespace keeps its own layout. An export of every namespace is a zip with
a folder for each.

An export can hold only approved translations. A key without a translation
either stays in the file with an empty text, or is left out; only JSON and ARB
can keep it. Files are named as the format expects, such as `vi.json`,
`app_vi.arb`, `Strings.vi.resx` or `values-vi/strings.xml`.
