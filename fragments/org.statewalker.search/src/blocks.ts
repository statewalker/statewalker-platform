// A document's blocks as pure functions (the wiki's sections, statewalker-platform#313, moved here
// with its index, statewalker-root#862): Markdown is split at its headings, any other text into
// chunks at blank lines, each with its line range. Which files are indexed, and a text's hash.

import type { Block } from "./api.js";

/** A block with its text. */
export interface TextBlock extends Block {
  text: string;
}

/** The longest text kept of a block; a plain text chunk's size. */
const BLOCK_MAX = 8000;
const CHUNK = 1500;

const MARKDOWN = /\.(md|markdown)$/i;
/** The text files indexed: prose, data and code. */
const TEXT =
  /\.(md|markdown|mdx|txt|text|rst|adoc|csv|tsv|json|jsonc|yaml|yml|toml|ini|xml|html|htm|css|scss|svg|js|mjs|cjs|jsx|ts|mts|cts|tsx|astro|vue|svelte|py|rb|go|rs|java|kt|c|h|cc|cpp|hpp|cs|swift|php|sh|bash|sql|graphql|proto)$/i;
/** Folders never indexed besides dot folders. */
const SKIPPED = new Set(["node_modules"]);

/** Whether a file is indexed (its path in its project): a text file, outside dot folders and
 * node_modules. */
export const indexable = (path: string) => TEXT.test(path) && listed(path);

/** Whether a file is one of the project's own: outside dot folders and node_modules, and no dot
 * file. */
export const listed = (path: string) =>
  !path
    .split("/")
    .slice(0, -1)
    .some((part) => part.startsWith(".") || SKIPPED.has(part)) &&
  !(path.split("/").pop() ?? "").startsWith(".");

/** Whether a folder is entered when listing a project's files. */
export const entered = (name: string) => !name.startsWith(".") && !SKIPPED.has(name);

/** A path's extension, lower case ("md"), "" when none. */
/** Whether a path is `prefix` or under it ("" holds every path). */
export const at = (prefix: string) => (path: string) =>
  !prefix || path === prefix || path.startsWith(`${prefix}/`);

export const extensionOf = (path: string) => {
  const name = path.split("/").pop() ?? "";
  const at = name.lastIndexOf(".");
  return at > 0 ? name.slice(at + 1).toLowerCase() : "";
};

const basename = (path: string) => path.split("/").pop() ?? path;

/** A heading's key: its words, lower case, joined by hyphens. */
const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/[\s-]+/g, "-");

/** A Markdown heading's title, without the hashes that may close it; undefined for another line. Its
 * time grows with the line's length only, whatever the line holds. */
export function headingOf(line: string): string | undefined {
  const marks = /^#{1,6}(?=\s)/.exec(line);
  if (!marks) return undefined;
  const text = line.slice(marks[0].length).trim();
  if (!text) return undefined;
  let end = text.length;
  while (end > 0 && text[end - 1] === "#") end--;
  // hashes only are a title of one
  const title = text.slice(0, end).trimEnd() || "#";
  // U+2028 and U+2029 end a line too
  return /[\u2028\u2029]/.test(title) ? undefined : title;
}

function markdownBlocks(path: string, lines: string[]): TextBlock[] {
  const blocks: TextBlock[] = [];
  const seen = new Map<string, number>();
  let current: Omit<TextBlock, "text" | "endLine"> & { body: string[] } = {
    key: "",
    title: basename(path),
    startLine: 1,
    body: [],
  };
  const close = (endLine: number) => {
    const text = current.body.join("\n").trim();
    // the preamble only when it says something; a heading is a block even when empty
    if (current.key !== "" || text)
      blocks.push({
        key: current.key,
        title: current.title,
        startLine: current.startLine,
        endLine,
        text: text.slice(0, BLOCK_MAX),
      });
  };
  let fence = false;
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const title = fence ? undefined : headingOf(line);
    if (title === undefined) {
      current.body.push(line);
      return;
    }
    close(i);
    const base = slug(title) || "section";
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    current = { key: n === 1 ? base : `${base}-${n}`, title, startLine: i + 1, body: [] };
  });
  close(lines.length);
  return blocks;
}

function textBlocks(path: string, lines: string[]): TextBlock[] {
  const blocks: TextBlock[] = [];
  let start = 0;
  let body: string[] = [];
  let size = 0;
  const close = (end: number) => {
    const text = body.join("\n").trim();
    if (text)
      blocks.push({
        key: `p${blocks.length + 1}`,
        title: basename(path),
        startLine: start + 1,
        endLine: end,
        text: text.slice(0, BLOCK_MAX),
      });
    body = [];
    size = 0;
  };
  lines.forEach((line, i) => {
    // a chunk ends at a blank line once it is full
    if (line.trim() === "" && size >= CHUNK - 200) {
      close(i);
      start = i + 1;
      return;
    }
    if (size + line.length > CHUNK && body.length) {
      close(i);
      start = i;
    }
    if (!body.length && line.trim() === "") {
      start = i + 1;
      return;
    }
    body.push(line);
    size += line.length + 1;
  });
  close(lines.length);
  return blocks;
}

/** A document's blocks. */
export function blocksOf(path: string, text: string): TextBlock[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  return MARKDOWN.test(path) ? markdownBlocks(path, lines) : textBlocks(path, lines);
}

/** A stable hash of a text (FNV-1a, 32 bits, and its length). */
export function hashOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(16).padStart(8, "0")}-${text.length}`;
}
