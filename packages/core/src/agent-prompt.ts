import { FORMAT_IDS } from "./formats/types";

export type AgentProject = {
  name: string;
  slug: string;
  sourceLang: string;
  languages: readonly string[];
};

export const agentAddress = (origin: string) => `${origin}/mcp`;

export const agentPrompt = (
  origin: string,
  project: AgentProject,
) => `Connect this repository to Tessera, our translation management system.

Project
- Server: ${origin}
- Project: ${project.name} (${project.slug})
- Source language: ${project.sourceLang}
- Languages: ${project.languages.join(", ") || "none yet"}

Never ask me to paste a key, a token or a password into this chat. If a step fails, stop and show me the command and its error.

1. Add the Tessera MCP server to your own settings. Its address is ${agentAddress(origin)}, over HTTP.
   Claude Code: claude mcp add --transport http tessera ${agentAddress(origin)}
   Codex: codex mcp add tessera --url ${agentAddress(origin)}
   Cursor and most other clients: ${JSON.stringify({ mcpServers: { tessera: { url: agentAddress(origin) } } })}
   Your app opens a page where I sign in and approve. If your app can only start local commands, use "tessera mcp --url ${origin}" after step 2.

2. Ask me how the tessera command is installed in this repository, then run:
   tessera login --url ${origin}
   It shows a link and a code. Show me both. I open the link, check that the code is the same and approve.

3. Find the source translation file and run this from the root of the repository:
   tessera init --url ${origin} --project ${project.slug} --source <file>
   The format is read from the file. If that fails, add --format with one of: ${FORMAT_IDS.join(", ")}.

4. Show me what would change, and wait for my answer before you send anything:
   tessera push --dry-run
   After I agree, send it and check the result:
   tessera push
   tessera status

When you are done, tell me which file is connected, how many keys it has, and whether I need to restart you before the Tessera tools appear. Do not commit anything.
`;
