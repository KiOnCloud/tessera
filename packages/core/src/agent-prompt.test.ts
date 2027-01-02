import { expect, test } from "vitest";
import { agentPrompt } from "./agent-prompt";

const project = { name: "Shop", slug: "shop", sourceLang: "en", languages: ["vi", "ja"] };

test("the prompt names the server and the project, and asks for no secret", () => {
  const prompt = agentPrompt("https://t.example", project);

  expect(prompt).toContain("https://t.example/mcp");
  expect(prompt).toContain("tessera init --url https://t.example --project shop --source <file>");
  expect(prompt).toContain("Languages: vi, ja");
  expect(prompt).toContain("Never ask me to paste a key");
  expect(prompt).not.toContain("TESSERA_API_KEY");
  expect(agentPrompt("https://t.example", { ...project, languages: [] })).toContain("none yet");
});
