// A page as it is saved: its statements, each with the numbers of its sources, then the sources
// with the exact words. A number links the file and shows the words. What a person wrote on the page
// is kept under its heading.

import type { SectionPlace } from "@statewalker/system.files/api";
import type { SitePage, Topic } from "./contents.js";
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
  text: string;
}

/** The words of the page that are not the model's. */
export interface PageTexts {
  sources: string;
  nothing: string;
  place(place: SectionPlace): string;
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** Text the model wrote, as text: it may repeat what a file says, an image's address say. */
export const escaped = (text: string) =>
  oneLine(text)
    .replace(/[\\`*_[\]<>|~]/g, "\\$&")
    .replace(/&(?=#?\w+;)/g, "\\&")
    .replace(/^([#+-]|\d+[.)])(?=\s|$)/, (m) => `\\${m}`.replace(/^\\(\d+)/, "$1\\"));

/** The address of `path` from a page in `folder` (both in the project). */
export function linkTo(folder: string, path: string): string {
  const from = folder.split("/").filter(Boolean);
  const to = path.split("/");
  while (from.length && to.length > 1 && from[0] === to[0]) {
    from.shift();
    to.shift();
  }
  return [
    ...from.map(() => ".."),
    ...to.map((p) =>
      encodeURIComponent(p).replace(/[()']/g, (c) => `%${c.charCodeAt(0).toString(16)}`),
    ),
  ].join("/");
}

/** A link's title: the words a number shows. */
const titleText = (text: string) => oneLine(text).replace(/[\\"]/g, "\\$&");
const QUOTE_SHOWN = 300;
const short = (text: string) =>
  text.length > QUOTE_SHOWN ? `${text.slice(0, QUOTE_SHOWN).trimEnd()}…` : text;

export function renderPage(o: {
  page: SitePage;
  folder: string;
  written: ReadonlyMap<string, Written>;
  facts: ReadonlyMap<string, Fact>;
  kept: readonly Kept[];
  texts: PageTexts;
}): string {
  const { page, folder, written, facts, texts } = o;
  const numbers = new Map<string, number>();
  const reference = (id: string) => {
    const fact = facts.get(id);
    if (!fact) return "";
    const n = numbers.get(id) ?? numbers.size + 1;
    numbers.set(id, n);
    return `[${n}](${linkTo(folder, fact.path)} "${titleText(short(fact.quote))}")`;
  };
  const kept = [...o.kept];
  const keptUnder = (heading: string) => {
    const own = kept.filter((k) => k.heading === heading);
    for (const k of own) kept.splice(kept.indexOf(k), 1);
    return own.map((k) => k.text);
  };
  const blocks = [`# ${escaped(page.title)}`];
  const add = (topic: Topic) => {
    if (topic.depth)
      blocks.push(`${"#".repeat(Math.min(6, topic.depth + 1))} ${escaped(topic.title)}`);
    const paragraphs = written.get(topic.key) ?? [];
    for (const paragraph of paragraphs) {
      const text = paragraph
        .map((s) => `${escaped(s.text)} ${s.facts.map(reference).filter(Boolean).join(" ")}`.trim())
        .join(" ");
      if (text) blocks.push(text);
    }
    const own = keptUnder(topic.depth ? topic.title : "");
    blocks.push(...own);
    // a page that only holds sections has no text of its own to miss
    if (!paragraphs.length && !own.length && (topic.depth || page.topics.length === 1))
      blocks.push(`*${texts.nothing}*`);
  };
  for (const topic of page.topics) add(topic);
  // a person's, whose heading is gone
  blocks.push(...kept.map((k) => k.text));
  if (numbers.size) {
    blocks.push(`## ${texts.sources}`);
    blocks.push(
      [...numbers]
        .map(([id, n]) => {
          const fact = facts.get(id) as Fact;
          const where = texts.place(fact.place);
          const name = escaped(`${fact.path}${where ? `, ${where}` : ""}`);
          return `${n}. [${name}](${linkTo(folder, fact.path)}): “${escaped(short(fact.quote))}”`;
        })
        .join("\n"),
    );
  }
  return `${blocks.join("\n\n")}\n`;
}

/** A page's blocks, each under its heading; the list of sources is left out. */
function blocksOf(text: string, sources: string): Kept[] {
  const blocks: Kept[] = [];
  let heading = "";
  let block: string[] = [];
  let fence = "";
  let listed = false;
  const close = () => {
    if (block.length && !listed) blocks.push({ heading, text: block.join("\n") });
    block = [];
  };
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const mark = /^\s{0,3}(```+|~~~+)/.exec(line)?.[1];
    if (fence) {
      block.push(line);
      if (mark?.startsWith(fence)) fence = "";
      continue;
    }
    if (mark) fence = mark;
    const title = /^(#{1,6})\s+(\S.*)$/.exec(line);
    if (title) {
      close();
      heading =
        title[1] === "#" ? "" : (title[2] as string).replace(/\\(?=[^\p{L}\p{N}\s])/gu, "").trim();
      listed = title[1] === "##" && heading === sources;
    } else if (line.trim()) block.push(line.trimEnd());
    else close();
  }
  close();
  return blocks;
}

/** The fingerprints of a page's blocks, as it is saved. */
export const blockHashes = (text: string, sources: string) =>
  blocksOf(text, sources).map((b) => hashOf(b.text));

/** What a person wrote on the page since: the blocks that were not there when it was saved. */
export function keptBlocks(text: string, saved: readonly string[], sources: string): Kept[] {
  const known = new Set(saved);
  return blocksOf(text, sources).filter((b) => !known.has(hashOf(b.text)));
}
