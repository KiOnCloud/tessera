# Contributing

Thank you for looking at Tessera.

## Issues are welcome, pull requests are not yet

During the MVP the project accepts **issues only**. Bug reports, questions and
feature requests are all useful: open one at
https://github.com/KiOnCloud/tessera/issues.

Pull requests from outside the team are closed without review for now. The
reason is the licence. Tessera is published under the
[PolyForm Noncommercial License 1.0.0](LICENSE), and KiOnCloud also runs it as
a commercial service. KiOnCloud can do both only while it holds the rights to
all of the code. A contribution from someone else would be licensed to the
project under the noncommercial terms like any other copy, which would not
allow the commercial service to include it. Accepting outside code therefore
needs a contributor licence agreement, and that process does not exist yet.

This will be revisited after the first release.

## Reporting a bug

Please include:

- what you did, what you expected and what happened instead;
- whether you use the hosted service or a self-hosted instance, and its version;
- the file format involved (flat JSON, nested JSON or Flutter ARB), with a
  small sample file when the bug is about import or export.

Do not put API keys, passwords or private translation content in an issue.

## For the team

Setup, the checks to run before a commit, and the commit message rules are in
[README.md](README.md) and [AGENTS.md](AGENTS.md). Every rule and the script
that enforces it is listed in [docs/quality-gates.md](docs/quality-gates.md).
