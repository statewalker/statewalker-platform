// A page as it is saved: its statements, each with the numbers of its sources, then the sources
// with the exact words. A number links the file and shows the words. What a person wrote on the page
// is kept where it is: under its heading, with the headings of its own.

import type { SectionPlace } from "@statewalker/system.files/api";
import { linesOf, linkTo, webAddress } from "./addresses.js";
import { cellOf, notYours, type PageChart } from "./charts.js";
import type { SitePage, Topic } from "./contents.js";
import { flowBlock, LEAST, modulesOf, notTheirs, type PageFlow } from "./diagrams.js";
import type { Repository } from "./repository.js";
import type { SavedPage } from "./state.js";
import { hashOf } from "./words.js";

/** What a source says: one short statement, and the exact words it rests on. */
export interface Fact {
  /** The same words in the same file are the same fact. */
  id: string;
  statement: string;
  quote: string;
  /** The file, its path in the project, and where in it. */
  path: string;
  section: string;
  place: SectionPlace;
  /** What stands above its words (heads.ts), where it is kept with them. */
  heads?: string[];
  /** The commit it was read from, and where that commit's files are on the web. */
  at?: { commit: string; web?: string };
}

/** A total or a difference that stands in no file: code works it out again. */
export interface Computed {
  op: "sum" | "difference" | "count";
  of: string[];
  result: string;
}

/** A sentence of a page, with the facts it rests on. */
export interface Statement {
  text: string;
  facts: string[];
  computed?: Computed;
}

/** What is written of a topic: paragraphs of statements. */
export type Written = Statement[][];

/** A person's own paragraph, and the heading it is under ("": the page's first part). */
export interface Kept {
  heading: string;
  /** Before the page's title (its properties), or after its list of sources. */
  at?: "top" | "end";
  text: string;
}

/** The words of the page that are not the model's. */
export interface PageTexts {
  sources: string;
  nothing: string;
  place(place: SectionPlace): string;
  /** What stands under a chart: the link to its table. */
  data(file: string): string;
  /** What stands under a diagram of modules, and under a flow, with its sources' numbers. */
  modules: string;
  flow(sources: string): string;
  /** The line that leads to other pages of the site. */
  also(pages: string): string;
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** Text between backquotes, each pair from the left, as a reader of Markdown takes them. */
const QUOTED = /(?<!`)`([^`]+)`(?!`)/g;
/** The name of code. What could make a link, an image or HTML is no name: a reader of Markdown may
 * take a backquote for part of an address before it, and read on. Nor is what would begin an
 * expression in a page of notebooks (`plainBraces`). */
const CODE = /^(?!.*\$\{)[^[\]<>!\\]+$/;

/** `${` begins code in a page of notebooks, and where its text is code or not depends on all marks
 * before it: so it is never written, its brace is. */
const plainBraces = (text: string) => text.replace(/\$\{/g, () => "$&#123;");

const ADDRESS = /(?:https?:|www\.)\S*$/i;

/** Text the model wrote, as text: it may repeat what a file says, an image's address say. Only
 * the names of code between backquotes are shown as code. */
export const escaped = (text: string) => marked(oneLine(text), true);

/** A line, or a part of one (`start`: the one it starts with), as text. What is quoted as code and
 * is no name of it is text like the rest, without its backquotes. */
function marked(text: string, start: boolean): string {
  let out = "";
  // the text since the last name: escaped as a whole, as what makes a mark may stand on both sides
  // of a backquote taken away
  let plain = "";
  let first = start;
  const close = () => {
    // a line begins with its first letter: a mark after a space would still be one
    out += escapedPart(first ? plain.trimStart() : plain, first);
    first = false;
    plain = "";
  };
  let at = 0;
  for (const { 0: quoted, 1: inner = "", index } of text.matchAll(QUOTED)) {
    plain += text.slice(at, index);
    at = index + quoted.length;
    if (CODE.test(inner) && !ADDRESS.test(plain)) {
      close();
      out += quoted;
    } else plain += inner;
  }
  plain += text.slice(at);
  close();
  return out;
}

const escapedPart = (text: string, first: boolean) => {
  const marks = plainBraces(text.replace(/[\\`*_[\]<>|~]/g, "\\$&").replace(/&(?=#?\w+;)/g, "\\&"));
  return first
    ? marks.replace(/^([#+-]|\d+[.)])(?=\s|$)/, (m) => `\\${m}`.replace(/^\\(\d+)/, "$1\\"))
    : marks;
};

/** A text without the marks `escaped` adds. */
const bare = (text: string) =>
  text.replace(/(?<!\\)&#123;/g, "{").replace(/\\(?=[^\p{L}\p{N}\s])/gu, "");

/** A text to be compared with one saved before or since: without the marks `escaped` adds, nor the
 * backquotes it may take away. */
export const unescaped = (text: string) => bare(text).replace(/`/g, "");

/** Whether a heading of a page is that title, which it may show without its backquotes. */
export const sameHeading = (heading: string, title: string) =>
  heading.replace(/`/g, "") === title.replace(/`/g, "");

/** A fact's exact words as they are shown: those of a Markdown file without the marks of its bold
 * and slanted words, headings and links. */
export function quoteOf({ path, quote }: Pick<Fact, "path" | "quote">): string {
  if (!/\.(?:md|markdown|mdx)$/i.test(path)) return quote;
  const codes: string[] = [];
  return quote
    .replace(/`[^`\n]+`/g, (code) => `\uE000${codes.push(code) - 1}\uE001`)
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/!?\[([^\]\n]*)\]\([^()\s]*(?:\s+"[^"\n]*")?\)/g, "$1")
    .replace(/(?<![\w*])(\*\*|__)(?=\S)([^\n]+?)(?<=\S)\1(?![\w*])/g, "$2")
    .replace(/(?<![\w*])([*_])(?=[^\s*_])([^*_\n]*?)(?<=\S)\1(?![\w*])/g, "$2")
    .replace(/\uE000(\d+)\uE001/g, (_, n) => codes[Number(n)] ?? "");
}

/** The address of a fact's words from a page in `folder`: its file, and its lines in one of code. */
const linkOf = (folder: string, { path, place }: Fact) =>
  `${linkTo(folder, path)}${linesOf(path, place)}`;

/** A link's title: the words a number shows, where nothing is drawn as code. A reader of Markdown
 * may end it too early (after a backslash, say): what follows is then text, no image. */
const titleText = (fact: Fact) =>
  plainBraces(
    oneLine(short(quoteOf(fact)).replace(/`/g, ""))
      .replace(/[\\"[\]<>~]/g, "\\$&")
      .replace(/&(?=#?\w+;)/g, "\\&"),
  );
const QUOTE_SHOWN = 300;
const short = (text: string) =>
  text.length > QUOTE_SHOWN ? `${text.slice(0, QUOTE_SHOWN).trimEnd()}…` : text;

/** The numbers of a page's sources, in the order they are first named, and their list. */
function sourcesOf(folder: string, facts: ReadonlyMap<string, Fact>, texts: PageTexts) {
  const numbers = new Map<string, number>();
  const nameOne = (id: string) => {
    const n = numbers.get(id) ?? numbers.size + 1;
    numbers.set(id, n);
    return n;
  };
  return {
    nameOne,
    reference(id: string): string {
      const fact = facts.get(id);
      return fact ? `[${nameOne(id)}](${linkOf(folder, fact)} "${titleText(fact)}")` : "";
    },
    list(): string[] {
      if (!numbers.size) return [];
      const lines = [...numbers].map(([id, n]) => {
        const fact = facts.get(id) as Fact;
        const where = texts.place(fact.place);
        const name = escaped(`${fact.path}${where ? `, ${where}` : ""}`);
        const web = webAddress(fact);
        const commit = fact.at?.commit.slice(0, 7);
        const at = commit ? ` (${web ? `[${commit}](${web})` : commit})` : "";
        return `${n}. [${name}](${linkOf(folder, fact)})${at}: “${escaped(short(quoteOf(fact)))}”`;
      });
      return [`## ${texts.sources}`, lines.join("\n")];
    },
  };
}

/** A number, or several, that name sources in a text: "[1]", "[1, 2]". */
const NAMED = /(\[\d+(?:\s*,\s*\d+)*\])/;
const numbersOf = (named: string) => (named.match(/\d+/g) ?? []).map(Number);

const BOLD = /\*\*(?=\S)([^*\n]+?)(?<=\S)\*\*/;

/** The numbers a text names its sources by. */
export const numbersNamed = (text: string): number[] =>
  text
    .split(NAMED)
    .filter((_, i) => i % 2)
    .flatMap(numbersOf);

/** A page made of a text given: its paragraphs, lists, headings and bold words stay, all else in it
 * is text, never a link, HTML or code that runs. "[1]" in it is the first of `facts`. */
export function renderGiven(o: {
  title: string;
  text: string;
  folder: string;
  facts: readonly Fact[];
  texts: PageTexts;
}): string {
  const { folder, facts, texts } = o;
  const sources = sourcesOf(folder, new Map(facts.map((f) => [f.id, f])), texts);
  const plainly = (text: string) =>
    text
      .split(NAMED)
      .map((part, i) =>
        i % 2
          ? numbersOf(part)
              .map((n) => sources.reference(facts[n - 1]?.id ?? ""))
              .join(" ")
          : marked(part, false),
      )
      .join("");
  const inline = (text: string) =>
    text
      .split(BOLD)
      .map((part, i) => (i % 2 ? `**${plainly(part)}**` : plainly(part)))
      .join("");
  const line = (text: string) => {
    const [, indent = "", mark = "", rest = ""] =
      /^(\s*)((?:[-*+]|\d+[.)]|#{1,6})\s+)?(.*)$/.exec(text) ?? [];
    // the page has its own title
    const own = /^#\s/.test(mark) ? `#${mark}` : mark;
    const words = own ? inline(rest) : inline(rest).replace(/^([#+-]|\d+[.)])(?=\s|$)/, "\\$1");
    // as deep as a list goes: more would be a block of code
    return `${own && !own.startsWith("#") ? indent.slice(0, 6) : ""}${own}${words}`.trimEnd();
  };
  const body = o.text.replace(/\r\n?/g, "\n").trim().split("\n").map(line).join("\n");
  for (const { id } of facts) sources.nameOne(id);
  return plainBraces(`${[`# ${escaped(o.title)}`, body, ...sources.list()].join("\n\n")}\n`);
}

export function renderPage(o: {
  page: SitePage;
  folder: string;
  written: ReadonlyMap<string, Written>;
  facts: ReadonlyMap<string, Fact>;
  kept: readonly Kept[];
  charts?: readonly PageChart[];
  /** The repository its files are, and the flow found in what it says. */
  repository?: Repository;
  flow?: PageFlow;
  /** The line that leads to other pages of the site. */
  also?: string;
  texts: PageTexts;
}): string {
  const { page, folder, written, facts, texts } = o;
  const sources = sourcesOf(folder, facts, texts);
  const kept = [...o.kept];
  const keptUnder = (heading: string) => {
    const own = kept.filter((k) => !k.at && sameHeading(k.heading, heading));
    for (const k of own) kept.splice(kept.indexOf(k), 1);
    return own.map((k) => k.text);
  };
  // a chart and the link to its table are one block: whoever changes one keeps both
  const charts = notYours(
    (o.charts ?? []).map((chart) => ({
      topic: chart.topic,
      data: chart.data,
      block: `${cellOf(chart)}\n*${texts.data(`[${escaped(chart.path)}](${linkTo(folder, chart.path)})`)}*`,
    })),
    kept.map((k) => k.text),
  );
  const modules = o.repository && modulesOf(o.repository, written.values(), facts);
  const flow = o.flow && o.flow.steps.length >= LEAST ? o.flow : undefined;
  const diagrams = notTheirs(
    [
      ...(modules
        ? [{ topic: page.topics[0]?.key, block: modules, under: () => texts.modules }]
        : []),
      ...(flow
        ? [
            {
              topic: flow.topic,
              block: flowBlock(flow.steps),
              under: () =>
                texts.flow(
                  [...new Set(flow.steps.flatMap((s) => s.facts))].map(sources.reference).join(" "),
                ),
            },
          ]
        : []),
    ],
    kept.map((k) => k.text),
  );
  const blocks = [
    ...kept.filter((k) => k.at === "top").map((k) => k.text),
    `# ${escaped(page.title)}`,
  ];
  const add = (topic: Topic) => {
    if (topic.depth)
      blocks.push(`${"#".repeat(Math.min(6, topic.depth + 1))} ${escaped(topic.title)}`);
    const paragraphs = written.get(topic.key) ?? [];
    for (const paragraph of paragraphs) {
      const text = paragraph
        .map((s) =>
          `${escaped(s.text)} ${s.facts.map(sources.reference).filter(Boolean).join(" ")}`.trim(),
        )
        .join(" ");
      if (text) blocks.push(text);
    }
    blocks.push(...charts.filter((c) => c.topic === topic.key).map((c) => c.block));
    for (const d of diagrams) if (d.topic === topic.key) blocks.push(`${d.block}\n*${d.under()}*`);
    const own = keptUnder(topic.depth ? topic.title : "");
    blocks.push(...own);
    // a page that only holds sections has no text of its own to miss
    if (!paragraphs.length && !own.length && (topic.depth || page.topics.length === 1))
      blocks.push(`*${texts.nothing}*`);
  };
  for (const topic of page.topics) add(topic);
  // a person's, whose heading is gone
  blocks.push(...kept.filter((k) => !k.at).map((k) => k.text));
  if (o.also) blocks.push(o.also);
  blocks.push(...sources.list());
  blocks.push(...kept.filter((k) => k.at === "end").map((k) => k.text));
  return `${blocks.join("\n\n")}\n`;
}

/** One line, as it is compared with those saved. */
const hashLine = (line: string) => hashOf(line.trim());

interface Block extends Kept {
  /** A heading's own title. */
  title?: string;
}

/** A page's blocks, its headings among them. `known`: the fingerprints of the headings that are the
 * page's own; the others are text like any, under the one before. */
function blocksOf(text: string, sources: string, known?: ReadonlySet<string>): Block[] {
  const blocks: Block[] = [];
  let rest = text.replace(/\r\n?/g, "\n");
  const front = /^---[ \t]*\n(?:[\s\S]*?\n)?---[ \t]*(?:\n|$)/.exec(rest)?.[0];
  if (front) {
    blocks.push({ heading: "", at: "top", text: front.trimEnd() });
    rest = rest.slice(front.length);
  }
  let place: Pick<Kept, "heading" | "at"> = { heading: "" };
  let block: string[] = [];
  let fence = "";
  const close = () => {
    if (block.length) blocks.push({ ...place, text: block.join("\n") });
    block = [];
  };
  for (const line of rest.split("\n")) {
    // "```note```" is code within a line, no fence
    const mark = /^\s{0,3}(```+(?=[^`]*$)|~~~+)/.exec(line)?.[1];
    if (fence) {
      block.push(line);
      if (mark?.startsWith(fence)) fence = "";
      continue;
    }
    if (mark) fence = mark;
    const [, level, written] = /^(#{1,6})\s+(\S.*)$/.exec(line) ?? [];
    if (level && written) {
      close();
      const title = bare(written).trim();
      if (!known || known.has(hashLine(line)))
        place =
          level === "##" && title === sources
            ? { heading: "", at: "end" }
            : { heading: level === "#" ? "" : title };
      blocks.push({ ...place, text: line.trimEnd(), title });
    } else if (line.trim()) block.push(line.trimEnd());
    else close();
  }
  // left open, it would take in what is written after it
  if (fence) block = [...block.join("\n").trimEnd().split("\n"), fence];
  close();
  return blocks;
}

/** The list of sources is known by its lines: a person may write between them. */
const hashesOf = (b: Block): string[] =>
  b.title !== undefined
    ? [hashLine(b.text)]
    : b.at === "end"
      ? b.text.split("\n").map(hashLine)
      : [hashOf(b.text)];

/** The fingerprints of a page's blocks, as it is written. */
export const blockHashes = (text: string, sources: string) => [
  ...new Set(blocksOf(text, sources).flatMap(hashesOf)),
];

/** What a person wrote on the page since: what was not there when it was saved, headings too. */
export function keptBlocks(text: string, saved: readonly string[], sources: string): Kept[] {
  const known = new Set(saved);
  return blocksOf(text, sources, known).flatMap(({ title, ...block }) => {
    const own =
      title === undefined && block.at === "end"
        ? block.text
            .split("\n")
            .filter((line) => !known.has(hashLine(line)))
            .join("\n")
        : hashesOf({ ...block, ...(title !== undefined && { title }) }).every((h) => known.has(h))
          ? ""
          : block.text;
    return own ? [{ ...block, text: own }] : [];
  });
}

/** A page written before `${` was kept out of it, without those the runtime wrote: a person's stay.
 * Undefined: there is none. */
export function withoutCode(
  text: string,
  saved: Pick<SavedPage, "blocks" | "sources">,
): { text: string; blocks: string[] } | undefined {
  const known = new Set(saved.blocks);
  const lines = (blocks: readonly { text: string }[]) =>
    new Set(blocks.flatMap((b) => b.text.split("\n").map((line) => line.trim())));
  const theirs = lines(keptBlocks(text, saved.blocks, saved.sources));
  // only what is known to be the runtime's is changed
  const ours = lines(
    blocksOf(text, saved.sources, known).filter((b) => hashesOf(b).some((h) => known.has(h))),
  );
  const next = text
    .split("\n")
    .map((line) =>
      line.includes("${") && ours.has(line.trim()) && !theirs.has(line.trim())
        ? plainBraces(line.replace(/`[^`]*\$\{[^`]*`/g, (code) => code.replace(/`/g, "\\`")))
        : line,
    )
    .join("\n");
  if (next === text) return undefined;
  const own = new Set(blockHashes(text, saved.sources).filter((hash) => !known.has(hash)));
  const made = blockHashes(next, saved.sources).filter((hash) => !own.has(hash));
  return { text: next, blocks: [...new Set([...saved.blocks, ...made])] };
}

const CELL =
  /^\s{0,3}(?:```+|~~~+)\s*(?:js|ts|jsx|tsx|ojs|sql|javascript|typescript|html|mermaid)\b/i;

/** Whether a person's block says something: a heading, the page's properties or a cell of code do
 * not. */
export const says = (kept: Kept) =>
  kept.at !== "top" && !/^#{1,6}\s.*$/.test(kept.text) && !CELL.test(kept.text);
