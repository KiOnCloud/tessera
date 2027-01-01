# AI agents

An AI agent can read, translate and check the strings of your projects. It
talks to your server over the [Model Context Protocol](https://modelcontextprotocol.io),
at the address `/mcp`. A project's **Settings** shows the whole address under
**AI agents**.

## Connect an agent

Add the address as a remote MCP server in your agent. With Claude Code:

```sh
claude mcp add --transport http tessera http://localhost:3000/mcp
```

The agent opens Tessera in your browser. There you see its name and where you
go after approving, and choose the workspace and what it may do. Approve only
what you started yourself.

An agent that only starts local commands uses the `tessera` command instead,
which passes its messages on with the login of your terminal
(see [cli.md](cli.md#log-in)):

```json
{
  "mcpServers": {
    "tessera": { "command": "npx", "args": ["tessera", "mcp", "--url", "http://localhost:3000"] }
  }
}
```

A program without a browser sends an API key of the project as
`Authorization: Bearer <key>`. It works for that one project and has no inbox.

## Set up a repository with a coding agent

**Copy set-up prompt** in the project's Settings copies a text for a coding
agent that works in your repository. It tells the agent to log in, write
`tessera.config.json` and send the source file. It holds no secret.

## What an agent may do

An agent works as you. It opens the projects you can open in the workspace you
chose, and it can never do more than you can: a translator's agent writes only
the languages of that translator. When your rights change, its rights change
with the next request. What it may do is narrowed further by what you ticked:
Read, Write or Translate, with the same meaning as for an
[API key](feature-map.md#api-keys-and-the-cli).

The agent is offered only the tools it may use:

| Tools | For |
|---|---|
| `list_projects`, `get_project` | The projects, their languages, coverage and the notes for translators |
| `list_strings`, `get_string`, `get_history`, `list_tags` | Finding and reading strings |
| `list_screenshots`, `get_screenshot` | Seeing where a string appears |
| `set_translations`, `add_strings`, `update_string` | Writing up to 25 strings in one call. Each string has its own result |
| `list_findings`, `ignore_finding` | The checks |
| `proofread` | Lets Claude on the server read translations for spelling and grammar |
| `list_glossary`, `save_term`, `delete_term`, `search_memory` | The glossary and the translation memory |
| `list_comments`, `write_comment`, `close_thread` | Comments |
| `change_many`, `list_operations`, `undo_change` | Actions on many strings, and Undo for 24 hours |
| `delete_strings`, `list_trash`, `restore_strings`, `purge_trash` | Deleting keys and getting them back |
| `import_file`, `export_file` | Text files |
| `list_publications`, `list_versions`, `publish_texts`, `go_back_to_version` | The [public addresses](feature-map.md#publishing) |
| `list_notifications`, `mark_notifications_read` | Your inbox |

A tool that deletes, publishes, changes much or counts towards the monthly AI limit answers
first with what it would do and does nothing. It acts only when it is called again with `confirm: true`. The
agent decides that, so set your agent to ask you before it uses such a tool.

Translations an agent reads were written by people. An agent that follows
instructions inside them can be misled, so give a narrower scope to an agent
that also works with other systems.

## Disconnect

**Connected apps** on your account page lists each agent and terminal, when it
was connected and when it was last used. **Disconnect** stops it at once. It
also stops when you leave the workspace or delete your account. Changing your
password does not stop it.

An agent that is not used for 30 days has to be approved again.

## For the makers of clients

The endpoint is stateless Streamable HTTP with JSON answers: `POST` only, no
session and no stream. It speaks the protocol revisions `2026-07-28`,
`2025-11-25`, `2025-06-18`, `2025-03-26` and `2024-11-05`.

It is an OAuth 2.1 server for itself. `/.well-known/oauth-protected-resource`
and `/.well-known/oauth-authorization-server` describe it. PKCE with `S256` is
required. A client names itself with the `https` address of its metadata
document, or registers at the registration endpoint, which gives it a secret
unless it asks for none. An access token works for an hour and a refresh token once; using a
spent refresh token again after a minute ends the connection.

Each message counts as one request against the limit of 120 a minute.
