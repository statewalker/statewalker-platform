// A notebook's page, made in the fragment's server part: its document (./document.ts) with its cells
// compiled by @statewalker/notebook-build's stages, its imports pointed at the CDN or at the site's
// own modules, in the frame of its site (./site.ts). It reads its text alone, and no file.

import type { Problem } from "@statewalker/fragment.build/api";
import {
  type CellDefinition,
  collectSpecifiers,
  transpileNotebook,
} from "@statewalker/notebook-build";
import MarkdownIt from "markdown-it";
import { ID, type PageSql, type PageUrls, type Rendered } from "./api.js";
import { type CodeCell, type Prose, readNotebook } from "./document.js";
import { PLACEHOLDER } from "./expressions.js";
import {
  addressOf,
  builtSpecifier,
  hrefOf,
  isCarried,
  isLocal,
  isMarkdown,
  isPictured,
  localPath,
  pagePath,
  picturePath,
  placed,
  scriptPath,
  scriptsOf,
} from "./names.js";
import { libraryOf } from "./packages.js";
import { sqlCells } from "./page-sql.js";
import { sectionsOf } from "./search.js";
import { escapeHtml, type Heading, pageHtml, type Site, stylesOf } from "./site.js";
import { newScript } from "./source-map.js";

type Notebook = Parameters<typeof transpileNotebook>[0];

/** What a compiled `jsx` cell imports, whatever its source does. */
const REACT = ["react", "react/jsx-runtime", "react-dom/client"];

/** Where a compile error says it stopped, "(3:7)", and its words without it. */
function errorOf(e: unknown): { line?: number; message: string } {
  const message = String((e as Error)?.message ?? e);
  const at = /\((\d+):(\d+)\)/.exec(message);
  return {
    ...(at && { line: Number(at[1]) }),
    message: message.replace(/\s*\(\d+:\d+\)\s*$/, ""),
  };
}

const textOf = (html: string) => html.replace(/<[^>]*>/g, "");
const slugOf = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "") || "section";

const isAddress = (href: string) => /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(href);
type Token = ReturnType<InstanceType<typeof MarkdownIt>["parse"]>[number];

/** Whether a link of the page `path` names a file outside of the project, which no site holds. */
const leadsOut = (path: string, link: Token | undefined) => {
  const href = String((link?.type === "link_open" && link.attrGet("href")) || "");
  return !!href && !/^#/.test(href) && !isAddress(href) && localPath(path, href) === undefined;
};

/** An entry of a page's list of sources, which begins with a link to a file outside of the project,
 * is where a citation goes: `source-<number>`. */
function markSources(path: string, tokens: Token[]): void {
  const open: { level: number; number: number }[] = [];
  for (const [i, token] of tokens.entries()) {
    if (token.type === "ordered_list_open")
      open.push({ level: token.level, number: Number(token.attrGet("start") ?? 1) });
    if (token.type === "ordered_list_close") open.pop();
    const list = open.at(-1);
    if (token.type !== "list_item_open" || token.level !== (list?.level ?? -1) + 1 || !list)
      continue;
    // its paragraph's text
    if (leadsOut(path, tokens[i + 2]?.children?.[0])) token.attrSet("id", `source-${list.number}`);
    list.number++;
  }
}

/** Links to files outside of the project: a number that shows the words it rests on goes to its
 * entry in the list of sources, any other is its text alone. */
function keepIn(path: string, children: Token[]): void {
  for (const [i, link] of children.entries()) {
    if (!leadsOut(path, link)) continue;
    const number = /^\d+$/.exec(children[i + 1]?.content ?? "")?.[0];
    if (number && link.attrGet("title") && children[i + 2]?.type === "link_close") {
      link.attrSet("href", `#source-${number}`);
      link.attrSet("class", "cite");
      continue;
    }
    const close = children.slice(i).find((t) => t.type === "link_close" && t.level === link.level);
    link.attrs = (link.attrs ?? []).filter(([name]) => name !== "href");
    link.tag = "span";
    if (close) close.tag = "span";
  }
}

/** What the elements of a page say of where they come from: their line, in the file that `<main>`
 * names. The preview reads them (`org.statewalker.preview`). */
const SOURCE_LINE = "data-source-line";

/** The line of the file that the line `at` of a prose's text is; its expressions may have taken
 * several each. */
const lineIn = ({ text, line, expressions }: Prose) =>
  line === undefined
    ? undefined
    : (at: number) => {
        const before = text.split("\n").slice(0, at).join("\n");
        const taken = [...before.matchAll(PLACEHOLDER)].map(
          ([, n]) => expressions[Number(n)]?.breaks ?? 0,
        );
        return line + at + taken.reduce((a, b) => a + b, 0);
      };

/** The Markdown of the page `path` as the site shows it: a heading has an id, a link to a notebook
 * goes to its page, and none leads out of the site's project. */
function renderer(
  path: string,
  outline: Heading[],
  shown: (html: string) => string,
  pictured: readonly string[] = [],
) {
  const markdown = new MarkdownIt({ html: true });
  const used = new Set<string>();
  markdown.core.ruler.push("site", ({ tokens, env }) => {
    markSources(path, tokens);
    for (const [i, token] of tokens.entries()) {
      keepIn(path, token.children ?? []);
      for (const child of token.children ?? []) {
        const src = String((child.type === "image" && child.attrGet("src")) || "");
        const [file = ""] = /^[^?#]*/.exec(src) ?? [];
        if (!isAddress(src) && isPictured(file, pictured)) child.attrSet("src", picturePath(file));
        const href = String((child.type === "link_open" && child.attrGet("href")) || "");
        if (href && !isAddress(href))
          child.attrSet(
            "href",
            href.replace(/^([^?#]*)/, (path) => (isMarkdown(path) ? pagePath(path) : path)),
          );
      }
      if (token.type !== "heading_open") continue;
      const inline = tokens[i + 1];
      const title = markdown.renderer.renderInline(inline?.children ?? [], markdown.options, {});
      const slug = slugOf(textOf(title).replace(PLACEHOLDER, ""));
      let id = slug;
      for (let n = 2; used.has(id); n++) id = `${slug}-${n}`;
      used.add(id);
      token.attrSet("id", id);
      const level = Number(token.tag.slice(1));
      if (level === 2 || level === 3)
        // no link and no cell in a link
        outline.push({ id, level, title: shown(title.replace(/<\/?a\b[^>]*>/g, "")) });
    }
    // where each block is written: who points at one in the preview means that line
    const { lineOf } = env as { lineOf?: (at: number) => number | undefined };
    for (const token of tokens) {
      const line = token.map && token.nesting === 1 ? lineOf?.(token.map[0]) : undefined;
      if (line !== undefined) token.attrSet(SOURCE_LINE, String(line));
    }
  });
  return markdown;
}

const still = ({ source, language }: CodeCell) =>
  `<pre><code class="language-${escapeHtml(language)}">${escapeHtml(source)}</code></pre>`;
const failed = (tag: string, message: string) =>
  `<${tag} class="cell-error">${escapeHtml(message)}</${tag}>`;

/** How an expression in the prose shows its value: as words in it, or as the element it is. */
const INLINE = `const inline = ({root}) => ({
  _node: root,
  fulfilled(value) {
    const nodes = Array.isArray(value) ? value : [value];
    root.className = "";
    root.replaceChildren(...nodes.map((node) => node instanceof Node ? node : String(node ?? "")));
  },
  rejected(error) {
    console.error(error);
    root.className = "cell-error";
    root.textContent = String(error);
  },
});`;

/** A cell's call of `define`, as what is before its code and what is after it. */
function defined(
  cell: CellDefinition,
  inline: boolean,
  table: boolean,
): [before: string, after: string] {
  const { id, inputs, outputs, output, autodisplay } = cell;
  const state = `{root: document.getElementById("cell-${id}"), variables: [], expanded: []}`;
  // `viewof x` and `mutable x` give x too: notebook-build does not say so, the names it gives do
  const autoview = output?.startsWith("viewof$");
  const automutable = output?.startsWith("initial ");
  const facts = JSON.stringify({
    id,
    inputs,
    outputs,
    output,
    autodisplay,
    // rows are shown as a table, not as an object
    ...(table && { displayMode: "table" }),
    ...(autoview && { autoview }),
    ...(automutable && { automutable }),
  });
  // an expression that calls display() says itself what it shows
  const observer = inline && autodisplay ? ", inline" : "";
  return [`define(${state}, {...${facts}, body:`, `}${observer});`];
}

/** The page of the notebook `path`, whose source is `text`, and its problems; `sql`: what its `sql`
 * cells ask, where the application has it. */
export function pageOf(
  path: string,
  text: string,
  urls: PageUrls,
  site: Site,
  sql?: PageSql,
): Rendered {
  const problems: Problem[] = [];
  const page = pagePath(path);
  const report = (e: unknown, first?: number) => {
    const { line, message } = errorOf(e);
    problems.push({
      builder: ID,
      path,
      ...(first !== undefined && { line: first + (line ?? 1) - 1 }),
      severity: "error",
      message,
    });
    return message;
  };
  try {
    const { title, parts } = readNotebook(path, text);

    // every cell and expression, compiled together: notebook-kit's ids count from 1
    const cells: object[] = [];
    const lines = new Map<number, number | undefined>();
    /** The cells of rows. */
    const tables = new Set<number>();
    const add = (cell: object, line?: number) => {
      const id = cells.length + 1;
      if ("mode" in cell && cell.mode === "sql") tables.add(id);
      cells.push({ pinned: false, hidden: false, ...cell, id });
      lines.set(id, line);
      return id;
    };
    const asking = sqlCells(page, sql);
    /** Cells that are not compiled, by their places among the parts: why. */
    const refused = new Map<number, string>();
    const numbered = parts.map((part, i) => {
      if (part.kind === "prose")
        return part.expressions.map(({ source, line }) => add({ mode: "js", value: source }, line));
      const { still, mode, source, hidden, output, database, line } = part;
      if (still) return [];
      const compiled = mode === "sql" ? asking.cell(part) : { value: source, database };
      if ("problem" in compiled) {
        refused.set(i, compiled.problem);
        return [];
      }
      return [add({ mode, hidden: !!hidden, output, ...compiled }, line)];
    });
    const notebook = { title, cells } as unknown as Notebook;
    const specifiers = collectSpecifiers(notebook);
    const pins = new Map([...specifiers, ...REACT].map((s) => [s, builtSpecifier(path, s, urls)]));
    const compiled = new Map(transpileNotebook(notebook, pins).map((cell) => [cell.id, cell]));

    const script = newScript();
    const given = asking.script([...compiled.values()]);
    script.add(
      `import {define${given.length ? ", main, sql" : ""}} from ${JSON.stringify(placed(page, urls.runtime, urls))};`,
    );
    for (const line of given) script.add(line);
    const inlines = parts.some((part) => part.kind === "prose" && part.expressions.length);
    if (inlines) script.add(INLINE);
    let runs = false as boolean;
    /** Where a cell shows its result, or why it does not compile. */
    const place = (id: number, tag: "div" | "span") => {
      const cell = compiled.get(id);
      if (!cell || cell.error !== undefined)
        return failed(tag, report(cell?.error ?? "The cell does not compile", lines.get(id)));
      const inline = tag === "span";
      const [before, after] = defined(cell, inline, tables.has(id));
      runs = true;
      script.add(before);
      script.addCell(cell.body, cell.map?.mappings, lines.get(id));
      script.add(after);
      const line = lines.get(id);
      const from = line === undefined ? "" : ` ${SOURCE_LINE}="${line}"`;
      return inline
        ? `<span id="cell-${id}"></span>`
        : `<div class="cell" id="cell-${id}"${from}></div>`;
    };

    const outline: Heading[] = [];
    let sources: string[] = [];
    const shown = (html: string) =>
      html.replace(PLACEHOLDER, (_, n) => escapeHtml(`\${${sources[Number(n)] ?? ""}}`));
    const markdown = renderer(path, outline, shown, urls.pictured);
    const main = parts.map((part, i) => {
      const ids = numbered[i] ?? [];
      if (part.kind === "cell") {
        const [id] = ids;
        const why = refused.get(i);
        if (why) return failed("div", report(why, part.line));
        if (id === undefined) return still(part);
        const result = place(id, "div");
        return part.echo ? `${result}\n${still(part)}` : result;
      }
      sources = part.expressions.map(({ source }) => source);
      // an expression in a tag stays text: no element can stand there
      const html = markdown
        .render(part.text, { lineOf: lineIn(part) })
        .replace(/<[a-z][^<>]*>/gi, (tag) => (tag.search(PLACEHOLDER) < 0 ? tag : shown(tag)));
      return html.replace(PLACEHOLDER, (_, n) => place(ids[Number(n)] as number, "span"));
    });

    const html = pageHtml(
      {
        page,
        file: path,
        title,
        site,
        outline,
        main: main.join("\n"),
        ...(runs && { script: hrefOf(`./${scriptPath(page).split("/").pop()}`) }),
      },
      urls,
    );
    const made = script.done(scriptPath(page), path, text);
    // what of the CDN the page names, of all that it may
    const named = [...pins].flatMap(([specifier, name]) => {
      const url = addressOf(specifier, urls.cdn);
      return url && runs && made.code.includes(JSON.stringify(name)) ? [url] : [];
    });
    const react = named.some((url) => /\/react(@[^/]*)?(\/|$)/.test(url));
    const names = [...compiled.values()]
      .flatMap((cell) => cell.inputs ?? [])
      .filter((name) => !asking.gives(name));
    if (react) names.push("ReactDOM");
    // a table of rows is one of its inputs
    if (tables.size) names.push("Inputs", ...(sql ? [] : ["DuckDBClient"]));
    const needs = {
      urls: [...new Set([...stylesOf(urls), ...(runs ? [urls.runtime] : []), ...named])].filter(
        (url) => isCarried(url, urls),
      ),
      library: runs ? libraryOf(names, made.code) : [],
    };
    for (const told of asking.problems()) problems.push({ builder: ID, path, ...told });
    const asks = asking.asks();
    const imports = [...specifiers.filter(isLocal), ...scriptsOf(main.join("\n"))];
    return {
      page: html,
      ...(runs && { script: made }),
      ...(urls.origin && { needs }),
      sections: sectionsOf(main.join("\n")),
      ...(asks && { asks }),
      imports: [...new Set(imports)],
      problems,
    };
  } catch (e) {
    report(e);
    return { imports: [], problems };
  }
}
