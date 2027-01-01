import { escapeHtml } from "../html";

export type Section = { id: string; title: string };
export type RenderedMarkdown = {
  title: string;
  description: string;
  html: string;
  sections: Section[];
};
type LinkOf = (address: string) => string;

const FENCE = /^(\s*)```(\S*)\s*$/;
const HEADING = /^(#{1,4}) (.+)$/;
const ITEM = /^(\s*)(?:[-*]|(\d+)\.) (.*)$/;
const TABLE_RULE = /^\|[\s:|-]+\|$/;
const INLINE = /(`+)(.+?)\1|\*\*(.+?)\*\*|(!?)\[((?:[^\]`]|`[^`]*`)*)\]\(([^)\s]+)\)/g;

const plainText = (text: string) =>
  text.replace(INLINE, (_, _ticks, code, bold, _image, label) => code ?? bold ?? label ?? "");

const slugOf = (title: string) =>
  plainText(title)
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Mark}\p{Number}\s_-]/gu, "")
    .trim()
    .replace(/\s/g, "-");

function inline(text: string, linkOf: LinkOf): string {
  let html = "";
  let from = 0;
  for (const match of text.matchAll(INLINE)) {
    const [whole, , code, bold, image, label = "", address = ""] = match;
    html += escapeHtml(text.slice(from, match.index));
    from = match.index + whole.length;
    if (code !== undefined) html += `<code>${escapeHtml(code)}</code>`;
    else if (bold !== undefined) html += `<strong>${inline(bold, linkOf)}</strong>`;
    else if (image === "!") {
      html += `<img src="${escapeHtml(linkOf(address))}" alt="${escapeHtml(label)}">`;
    } else html += `<a href="${escapeHtml(linkOf(address))}">${inline(label, linkOf)}</a>`;
  }
  return html + escapeHtml(text.slice(from));
}

const cellsOf = (row: string) =>
  row
    .trim()
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replaceAll("\\|", "|"));

const indentOf = (line: string) => line.length - line.trimStart().length;
const startsBlock = (line: string) =>
  line.trim() === "" ||
  [FENCE, HEADING, ITEM].some((start) => start.test(line)) ||
  line.startsWith("|");

function takeWhile(lines: readonly string[], from: number, belongs: (line: string) => boolean) {
  let to = from;
  while (to < lines.length && belongs(lines[to] ?? "")) to++;
  return to;
}

function fence(lines: readonly string[], at: number): [string, number] {
  const [, indent = "", language = ""] = FENCE.exec(lines[at] ?? "") ?? [];
  const end = takeWhile(lines, at + 1, (line) => line.trim() !== "```");
  const code = lines.slice(at + 1, end).map((line) => line.replace(indent, ""));
  const label = language === "" ? "" : ` data-language="${escapeHtml(language)}"`;
  return [`<pre tabindex="0"${label}><code>${escapeHtml(code.join("\n"))}</code></pre>`, end + 1];
}

function table(lines: readonly string[], at: number, linkOf: LinkOf): [string, number] {
  const end = takeWhile(lines, at, (line) => line.startsWith("|"));
  const row = (line: string, cell: "th" | "td") =>
    `<tr>${cellsOf(line)
      .map((text) => `<${cell}>${inline(text, linkOf)}</${cell}>`)
      .join("")}</tr>`;
  const [head = "", , ...body] = lines.slice(at, end);
  const rows = body.map((line) => row(line, "td")).join("");
  return [
    `<div class="site-table"><table><thead>${row(head, "th")}</thead><tbody>${rows}</tbody></table></div>`,
    end,
  ];
}

function list(lines: readonly string[], at: number, linkOf: LinkOf): [string, number] {
  const [, indent = "", first] = ITEM.exec(lines[at] ?? "") ?? [];
  const tag = first === undefined ? "ul" : "ol";
  const items: string[] = [];
  let next = at;
  while (next < lines.length) {
    const item = ITEM.exec(lines[next] ?? "");
    if (item === null || (item[1] ?? "").length !== indent.length) break;
    if ((item[2] === undefined) !== (first === undefined)) break;
    const end = takeWhile(
      lines,
      next + 1,
      (line) => line.trim() === "" || indentOf(line) > indent.length,
    );
    const inside = lines.slice(next + 1, end);
    const depth = Math.min(...inside.filter((line) => line.trim() !== "").map(indentOf), 80);
    const content = [item[3] ?? "", ...inside.map((line) => line.slice(depth))];
    const isLoose = content.some((line, index) => line.trim() === "" && index < content.length - 1);
    const html = blocks(content, linkOf);
    items.push(`<li>${isLoose ? html : html.replace(/^<p>(.*?)<\/p>/s, "$1")}</li>`);
    next = end;
  }
  const start = first === undefined || first === "1" ? "" : ` start="${first}"`;
  return [`<${tag}${start}>${items.join("")}</${tag}>`, next];
}

function blocks(lines: readonly string[], linkOf: LinkOf): string {
  const found: string[] = [];
  let at = 0;
  while (at < lines.length) {
    const line = lines[at] ?? "";
    let block = "";
    if (line.trim() === "") {
      at++;
      continue;
    }
    const heading = HEADING.exec(line);
    if (FENCE.test(line)) [block, at] = fence(lines, at);
    else if (heading !== null) {
      const [, marks = "", title = ""] = heading;
      const level = marks.length;
      block = `<h${level} id="${slugOf(title)}">${inline(title, linkOf)}</h${level}>`;
      at++;
    } else if (TABLE_RULE.test(lines[at + 1] ?? "")) [block, at] = table(lines, at, linkOf);
    else if (ITEM.test(line)) [block, at] = list(lines, at, linkOf);
    else {
      const end = Math.max(
        at + 1,
        takeWhile(lines, at + 1, (next) => !startsBlock(next)),
      );
      const text = lines
        .slice(at, end)
        .map((part) => part.trim())
        .join("\n");
      block = `<p>${inline(text, linkOf)}</p>`;
      at = end;
    }
    found.push(block);
  }
  return found.join("\n");
}

export function renderMarkdown(
  source: string,
  linkOf: LinkOf = (address) => address,
): RenderedMarkdown {
  const lines = source.replaceAll("\r\n", "\n").split("\n");
  const titleAt = lines.findIndex((line) => line.startsWith("# "));
  const leadAt = lines.findIndex((line, index) => index > titleAt && line.trim() !== "");
  const leadEnd = takeWhile(lines, leadAt, (line) => line.trim() !== "");
  return {
    title: plainText((lines[titleAt] ?? "").slice(2)),
    description: plainText(lines.slice(leadAt, leadEnd).join(" ")),
    html: blocks(lines.slice(leadAt), linkOf),
    sections: lines.flatMap((line) =>
      line.startsWith("## ")
        ? [{ id: slugOf(line.slice(3)), title: plainText(line.slice(3)) }]
        : [],
    ),
  };
}
