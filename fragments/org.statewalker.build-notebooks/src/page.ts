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
import { ID, type PageUrls, type Rendered } from "./api.js";
import { type CodeCell, readNotebook } from "./document.js";
import { PLACEHOLDER } from "./expressions.js";
import {
  addressOf,
  builtSpecifier,
  hrefOf,
  isCarried,
  isLocal,
  isMarkdown,
  pagePath,
  placed,
  scriptPath,
  scriptsOf,
} from "./names.js";
import { libraryOf } from "./packages.js";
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

/** Markdown as the page shows it: a heading has an id, and a link to a notebook goes to its page. */
function renderer(outline: Heading[], shown: (html: string) => string) {
  const markdown = new MarkdownIt({ html: true });
  const used = new Set<string>();
  markdown.core.ruler.push("site", ({ tokens }) => {
    for (const [i, token] of tokens.entries()) {
      for (const child of token.children ?? []) {
        const href = String((child.type === "link_open" && child.attrGet("href")) || "");
        if (href && !/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(href))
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
    root.className = "cell-error";
    root.textContent = String(error);
  },
});`;

/** A cell's call of `define`, as what is before its code and what is after it. */
function defined(cell: CellDefinition, inline: boolean): [before: string, after: string] {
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
    ...(autoview && { autoview }),
    ...(automutable && { automutable }),
  });
  // an expression that calls display() says itself what it shows
  const observer = inline && autodisplay ? ", inline" : "";
  return [`define(${state}, {...${facts}, body:`, `}${observer});`];
}

/** The page of the notebook `path`, whose source is `text`, and its problems. */
export function pageOf(path: string, text: string, urls: PageUrls, site: Site): Rendered {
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
    const add = (cell: object, line?: number) => {
      const id = cells.length + 1;
      cells.push({ pinned: false, hidden: false, ...cell, id });
      lines.set(id, line);
      return id;
    };
    const numbered = parts.map((part) =>
      part.kind === "cell"
        ? part.still
          ? []
          : [
              add(
                {
                  mode: part.mode,
                  value: part.source,
                  hidden: !!part.hidden,
                  output: part.output,
                  database: part.database,
                },
                part.line,
              ),
            ]
        : part.expressions.map(({ source, line }) => add({ mode: "js", value: source }, line)),
    );
    const notebook = { title, cells } as unknown as Notebook;
    const specifiers = collectSpecifiers(notebook);
    const pins = new Map([...specifiers, ...REACT].map((s) => [s, builtSpecifier(path, s, urls)]));
    const compiled = new Map(transpileNotebook(notebook, pins).map((cell) => [cell.id, cell]));

    const script = newScript();
    script.add(`import {define} from ${JSON.stringify(placed(page, urls.runtime, urls))};`);
    const inlines = parts.some((part) => part.kind === "prose" && part.expressions.length);
    if (inlines) script.add(INLINE);
    let runs = false as boolean;
    /** Where a cell shows its result, or why it does not compile. */
    const place = (id: number, tag: "div" | "span") => {
      const cell = compiled.get(id);
      if (!cell || cell.error !== undefined)
        return failed(tag, report(cell?.error ?? "The cell does not compile", lines.get(id)));
      const inline = tag === "span";
      const [before, after] = defined(cell, inline);
      runs = true;
      script.add(before);
      script.addCell(cell.body, cell.map?.mappings, lines.get(id));
      script.add(after);
      return inline ? `<span id="cell-${id}"></span>` : `<div class="cell" id="cell-${id}"></div>`;
    };

    const outline: Heading[] = [];
    let sources: string[] = [];
    const shown = (html: string) =>
      html.replace(PLACEHOLDER, (_, n) => escapeHtml(`\${${sources[Number(n)] ?? ""}}`));
    const markdown = renderer(outline, shown);
    const main = parts.map((part, i) => {
      const ids = numbered[i] ?? [];
      if (part.kind === "cell") {
        const [id] = ids;
        if (id === undefined) return still(part);
        const result = place(id, "div");
        return part.echo ? `${result}\n${still(part)}` : result;
      }
      sources = part.expressions.map(({ source }) => source);
      // an expression in a tag stays text: no element can stand there
      const html = markdown
        .render(part.text)
        .replace(/<[a-z][^<>]*>/gi, (tag) => (tag.search(PLACEHOLDER) < 0 ? tag : shown(tag)));
      return html.replace(PLACEHOLDER, (_, n) => place(ids[Number(n)] as number, "span"));
    });

    const html = pageHtml(
      {
        page,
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
    const names = [...compiled.values()].flatMap((cell) => cell.inputs ?? []);
    if (react) names.push("ReactDOM");
    // a table of rows is one of its inputs
    if (cells.some((cell) => (cell as { mode?: string }).mode === "sql"))
      names.push("Inputs", "DuckDBClient");
    const needs = {
      urls: [...new Set([...stylesOf(urls), ...(runs ? [urls.runtime] : []), ...named])].filter(
        (url) => isCarried(url, urls),
      ),
      library: runs ? libraryOf(names, made.code) : [],
    };
    const imports = [...specifiers.filter(isLocal), ...scriptsOf(main.join("\n"))];
    return {
      page: html,
      ...(runs && { script: made }),
      ...(urls.origin && { needs }),
      sections: sectionsOf(main.join("\n")),
      imports: [...new Set(imports)],
      problems,
    };
  } catch (e) {
    report(e);
    return { imports: [], problems };
  }
}
