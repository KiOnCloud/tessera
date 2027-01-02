import { expect, test } from "vitest";
import { renderMarkdown } from "./markdown";

const html = (source: string, linkOf?: (address: string) => string) =>
  renderMarkdown(`# Title\n\n${source}`, linkOf).html.trim();

test("the title and the first paragraph describe the page, without marks", () => {
  const { title, description, sections } = renderMarkdown(
    "# The `tessera` command\n\nIt sends **files** to\n[a project](x.md).\n\n## Log in\n\nNow.\n\n## What's new?\n",
  );
  expect(title).toBe("The tessera command");
  expect(description).toBe("It sends files to a project.");
  expect(sections).toEqual([
    { id: "log-in", title: "Log in" },
    { id: "whats-new", title: "What's new?" },
  ]);
});

test("text is escaped everywhere, also in code, links and tables", () => {
  const evil = '<img src=x onerror="alert(1)">';
  for (const source of [
    evil,
    `\`${evil}\``,
    `**${evil}**`,
    `## ${evil}`,
    `- ${evil}`,
    `| A |\n|---|\n| ${evil} |`,
    `\`\`\`html\n${evil}\n\`\`\``,
    `[${evil}](/x)`,
    `![${evil}](/x)`,
  ]) {
    expect(html(source)).not.toContain("<img src=x");
    expect(html(source)).toContain("&lt;img src=x");
  }
  expect(html('[x](/a"onclick="b)')).toBe('<p><a href="/a&quot;onclick=&quot;b">x</a></p>');
});

test("code keeps its marks, and a fence keeps its lines", () => {
  expect(html("Use `**not bold**` and `a|b`.")).toBe(
    "<p>Use <code>**not bold**</code> and <code>a|b</code>.</p>",
  );
  expect(html("```sh\n# no heading\n- no list\n\n  indented\n```")).toBe(
    '<pre tabindex="0" data-language="sh"><code># no heading\n- no list\n\n  indented</code></pre>',
  );
});

test("lists hold wrapped lines, code and lists of their own", () => {
  expect(html("- one\n  more\n- two\n  - inner\n- three")).toBe(
    "<ul><li>one\nmore</li><li>two\n<ul><li>inner</li></ul></li><li>three</li></ul>",
  );
  expect(html("1. **First.** Do\n   it.\n\n   ```sh\n   run\n   ```\n2. Second")).toBe(
    '<ol><li><p><strong>First.</strong> Do\nit.</p>\n<pre tabindex="0" data-language="sh"><code>run</code></pre></li><li>Second</li></ol>',
  );
});

test("tables keep a pipe that is escaped", () => {
  expect(html("| A | B |\n|---|:-:|\n| `x` | a \\| b |")).toBe(
    '<div class="site-table"><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td><code>x</code></td><td>a | b</td></tr></tbody></table></div>',
  );
});

test("links go where the caller says", () => {
  expect(html("See [`cli`](cli.md#log-in).", (address) => `/docs/${address}`)).toBe(
    '<p>See <a href="/docs/cli.md#log-in"><code>cli</code></a>.</p>',
  );
});
