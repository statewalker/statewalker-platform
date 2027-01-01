// A notebook as its page draws it: prose, with the expressions in it, and cells, each with its
// place in the file. In the fragment's server part, with the parsers.

import { parseNotebookHtml } from "@statewalker/notebook-build";
import { parseHTML } from "linkedom";
import MarkdownIt from "markdown-it";
import { type Expression, inTemplate, takeExpressions } from "./expressions.js";
import { frontMatter, isMarkdown, titleOf } from "./names.js";

export interface Prose {
  kind: "prose";
  /** Markdown, a placeholder for each expression. */
  text: string;
  expressions: (Expression & { line?: number })[];
  /** The line of the file its text starts at. */
  line?: number;
}
export interface CodeCell {
  kind: "cell";
  /** What notebook-build compiles it as, and its language as written. */
  mode: string;
  language: string;
  source: string;
  /** The line of the file its first line is at. */
  line?: number;
  /** Shown, never run. */
  still?: boolean;
  /** Its code is shown under its result. */
  echo?: boolean;
  /** Its result is not shown. */
  hidden?: boolean;
  /** Its answer is kept when the site is built. */
  save?: boolean;
  /** The variable that a SQL cell gives, and the database it asks. */
  output?: string;
  database?: string;
}
export interface NotebookDocument {
  title: string;
  parts: (Prose | CodeCell)[];
}

/** Languages whose blocks are cells, as in Observable Framework: a sample of code for a reader is
 * marked `run=false`, or by the long name (`typescript`). */
const CELLS = new Set(["js", "ts", "jsx", "tsx", "ojs", "sql"]);
/** Run as a template of notebook-kit's library. */
const TEMPLATES: Record<string, string> = {
  tex: "tex.block",
  dot: "dot",
  mermaid: "mermaid",
  html: "html",
};
/** What the platform's editors mark as a cell (`js cell`): more languages, all by that word. */
const LONG: Record<string, string> = { javascript: "js", typescript: "ts" };

/** `js echo run=false output="a b"`: the language, and what is said after it. */
export function readInfo(info: string): { language: string; said: Record<string, string> } {
  const [language = "", ...rest] = info.trim().match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [];
  const said = rest.map((word): [string, string] => {
    const [, name = word, value] = /^([^=]+)=(.*)$/.exec(word) ?? [];
    return [name, (value ?? "true").replace(/^(["'])(.*)\1$/, "$2")];
  });
  return { language: language.toLowerCase(), said: Object.fromEntries(said) };
}

/** A code block as a cell; undefined for a sample of code. */
export function cellOf(info: string, source: string, line?: number): CodeCell | undefined {
  const { language, said } = readInfo(info);
  const marked = said.cell === "true";
  const name = (marked && LONG[language]) || language;
  const template = name === "html" && !marked ? undefined : TEMPLATES[name];
  if (!CELLS.has(name) && !template) return undefined;
  const asked = (key: string) => said[key] !== undefined && said[key] !== "false";
  return {
    kind: "cell",
    mode: template ? "js" : name,
    language,
    source: template ? `${template}\`${inTemplate(source)}\`` : source,
    ...(line !== undefined && { line }),
    ...(said.run === "false" && { still: true }),
    ...(asked("echo") && { echo: true }),
    ...(asked("hidden") && { hidden: true }),
    ...(name === "sql" && asked("save") && { save: true }),
    ...(said.output && { output: said.output }),
    ...(said.database && { database: said.database }),
  };
}

const parser = new MarkdownIt({ html: true });
const linesIn = (text: string) => text.split("\n").length - 1;

function proseOf(markdown: string, line?: number): Prose[] {
  if (!markdown.trim()) return [];
  const { text, expressions } = takeExpressions(markdown);
  return [
    {
      kind: "prose",
      text,
      ...(line !== undefined && { line }),
      expressions: expressions.map((e) => ({
        ...e,
        ...(line !== undefined && { line: line + linesIn(markdown.slice(0, e.offset)) }),
      })),
    },
  ];
}

function readMarkdown(text: string): NotebookDocument["parts"] {
  const { body } = frontMatter(text);
  const before = linesIn(text.slice(0, text.length - body.length));
  const lines = body.split("\n");
  const parts: NotebookDocument["parts"] = [];
  let from = 0;
  for (const { type, level, map, info, content } of parser.parse(body, {})) {
    if (type !== "fence" || level !== 0 || !map) continue;
    const cell = cellOf(info, content.replace(/\n$/, ""), before + map[0] + 2);
    if (!cell) continue;
    parts.push(...proseOf(lines.slice(from, map[0]).join("\n"), before + from + 1), cell);
    from = map[1];
  }
  parts.push(...proseOf(lines.slice(from).join("\n"), before + from + 1));
  return parts;
}

/** A DOM for Notebook Kit's HTML, on every host. */
function dom() {
  const { document, DOMParser } = parseHTML(
    "<!doctype html><html><head></head><body></body></html>",
  );
  return { document, parser: new DOMParser() } as never;
}

function readKit(text: string): NotebookDocument["parts"] {
  return parseNotebookHtml(text, dom()).cells.flatMap((cell): NotebookDocument["parts"] => {
    const { mode, value, output, database, hidden } = cell;
    if (mode === "md") return proseOf(value);
    const said = `${mode} cell`;
    const at = value ? text.indexOf(value) : -1;
    const read = cellOf(said, value, at < 0 ? undefined : linesIn(text.slice(0, at)) + 1);
    if (!read) return [{ kind: "cell", mode, language: mode, source: value, still: true }];
    return [
      {
        ...read,
        ...(hidden && { hidden }),
        ...(output && { output }),
        ...(database && { database }),
      },
    ];
  });
}

/** The notebook `path`, whose source is `text`. */
export function readNotebook(path: string, text: string): NotebookDocument {
  const source = text.replace(/\r\n?/g, "\n");
  return {
    title: titleOf(path, source),
    parts: isMarkdown(path) ? readMarkdown(source) : readKit(source),
  };
}
