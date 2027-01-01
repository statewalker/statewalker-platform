// A site's contents page (`contents.md`): in its properties where to look (`sources`, paths and
// masks), then a tree of topics as a nested list. A topic with a link is a page of its own, one
// without is a section of the page above it; what follows the title says what should go in it.
//
//   ---
//   sources:
//     - clients/dupont/**
//     - "!**/drafts/**"
//   ---
//   # Dupont renovation
//
//   - [Budget](budget.md): what was agreed, and what was spent
//     - Agreed amounts: from the signed contracts only

import { hashOf } from "./words.js";

export const CONTENTS = "contents.md";
export const REPORT = "verification.md";
/** How much of its files it uses (coverage.ts). */
export const COVERAGE = "coverage-report.md";
/** What a check of its health proposes (health.ts), and what was done with it (log.ts): names no
 * page gets from its title. */
export const HEALTH = "_health.md";
export const LOG = "_log.md";
/** What these two hold when the site wrote them: a person's file of that name is left alone. */
export const KEPT_BY_SITE = "[//]: # (kept by the site)";
/** The files of a site's folder that are no page of it. */
export const OWN: readonly string[] = [CONTENTS, REPORT, COVERAGE, HEALTH, LOG];

/** Something to write about: a page, or a section of one. */
export interface Topic {
  /** The same as long as what should go in it is: a page's title is not part of it. */
  key: string;
  title: string;
  description?: string;
  /** What is said of the topics above it, the nearest last. */
  context: string[];
  /** 0 for the page itself, then its sections' depth. */
  depth: number;
}

export interface SitePage {
  /** Its file in the site's folder, which identifies it. */
  file: string;
  title: string;
  /** The page's own topic, then its sections'. */
  topics: Topic[];
}

/** What happens to the pages when files change. */
export type OnChange = "rewrite" | "mark";

export interface Contents {
  title: string;
  sources: string[];
  onChange: OnChange;
  pages: SitePage[];
  /** What it says that cannot be followed, each with its line. */
  problems: { line: number; problem: "no-page" | "bad-file" | "same-file"; text: string }[];
}

/** The most topics a site has, and how deep they go. */
export const MAX_TOPICS = 500;
const MAX_DEPTH = 6;

const unquote = (text: string) => {
  const t = text.trim();
  return /^(["']).*\1$/.test(t) && t.length > 1 ? t.slice(1, -1) : t;
};

/** The properties the contents page has: a list, or one value, by name. */
function propertiesOf(lines: readonly string[]): { end: number; values: Map<string, string[]> } {
  const values = new Map<string, string[]>();
  if (lines[0]?.trim() !== "---") return { end: 0, values };
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === "---");
  if (end < 0) return { end: 0, values };
  let list: string[] | undefined;
  for (const line of lines.slice(1, end)) {
    const item = /^\s*-\s+(\S.*)$/.exec(line);
    if (item) {
      list?.push(unquote(item[1] as string));
      continue;
    }
    const colon = line.indexOf(":");
    if (colon < 0 || /^\s/.test(line)) continue;
    const value = line.slice(colon + 1).trim();
    list = [];
    values.set(line.slice(0, colon).trim(), list);
    if (value.startsWith("[") && value.endsWith("]"))
      list.push(...value.slice(1, -1).split(",").map(unquote).filter(Boolean));
    else if (value) list.push(unquote(value));
  }
  return { end: end + 1, values };
}

/** A page's file: a Markdown file right in the site's folder, not one of the site's own. */
export function pageFile(href: string): string | undefined {
  let name = href;
  try {
    name = decodeURIComponent(href);
  } catch {
    return undefined;
  }
  name = name.replace(/^\.\//, "").normalize();
  if (!/^[^/\\:#?]+\.md$/i.test(name) || name.startsWith(".")) return undefined;
  return OWN.includes(name.toLowerCase()) ? undefined : name;
}

/** An item's title, its page's address if it links one, and what follows. */
export function itemOf(text: string): { title: string; href?: string; description?: string } {
  if (text.startsWith("[")) {
    const close = text.indexOf("](");
    const end = close < 0 ? -1 : text.indexOf(")", close);
    if (end > 0) {
      const rest = text.slice(end + 1).trim();
      const description = rest.replace(/^:\s*/, "");
      const href = text
        .slice(close + 2, end)
        .trim()
        .replace(/^<|>$/g, "");
      return { title: text.slice(1, close).trim(), href, ...(description && { description }) };
    }
  }
  const colon = text.indexOf(": ");
  if (colon < 0) return { title: text.replace(/:$/, "").trim() };
  return { title: text.slice(0, colon).trim(), description: text.slice(colon + 2).trim() };
}

/** Whether a page is a site's contents: it names its sources. */
export const isContents = (text: string) =>
  !!propertiesOf(text.split(/\r?\n/)).values.get("sources")?.length;

export function parseContents(text: string): Contents {
  const lines = text.split(/\r?\n/);
  const { end, values } = propertiesOf(lines);
  const contents: Contents = {
    title: "",
    sources: values.get("sources") ?? [],
    onChange: values.get("when-files-change")?.[0] === "mark" ? "mark" : "rewrite",
    pages: [],
    problems: [],
  };
  /** The items the next one may be under: their indents, their pages, what is said of them. */
  const above: {
    indent: number;
    page?: SitePage;
    depth: number;
    context: string[];
    /** The descriptions alone: a new title above rewrites nothing. */
    asks: string[];
  }[] = [];
  let topics = 0;
  lines.forEach((line, i) => {
    if (i < end) return;
    if (!contents.title && line.startsWith("# ")) contents.title = line.slice(2).trim();
    const item = /^(\s*)[-*+]\s+(\S.*)$/.exec(line);
    if (!item || topics >= MAX_TOPICS) return;
    const indent = (item[1] as string).replaceAll("\t", "    ").length;
    while (above.length && (above.at(-1)?.indent ?? 0) >= indent) above.pop();
    const up = above.at(-1);
    const { title, href, description } = itemOf((item[2] as string).trim());
    if (!title) return;
    const problem = (problem: Contents["problems"][number]["problem"]) =>
      contents.problems.push({ line: i + 1, problem, text: title });
    const context = up?.context ?? [];
    // what is said of a topic, for those below it
    const below = [...context, description ? `${title}: ${description}` : title];
    const topic = { title, context, ...(description && { description }) };
    const asks = [...(up?.asks ?? []), ...(description ? [description] : [])];
    const said = JSON.stringify([description ?? "", asks]);
    if (href !== undefined) {
      const file = pageFile(href);
      if (!file) problem("bad-file");
      else if (contents.pages.some((p) => p.file.toLowerCase() === file.toLowerCase()))
        problem("same-file");
      const page: SitePage = {
        file: file ?? "",
        title,
        topics: [{ ...topic, depth: 0, key: hashOf(`${file}\n${said}`) }],
      };
      if (file && contents.problems.at(-1)?.line !== i + 1) {
        contents.pages.push(page);
        topics++;
      }
      above.push({ indent, page, depth: 0, context: below, asks });
      return;
    }
    if (!up?.page) {
      problem("no-page");
      above.push({ indent, depth: 0, context: below, asks });
      return;
    }
    const depth = Math.min(MAX_DEPTH, up.depth + 1);
    up.page.topics.push({
      ...topic,
      depth,
      key: hashOf(`${up.page.file}\n${title}\n${said}`),
    });
    topics++;
    above.push({ indent, page: up.page, depth, context: below, asks });
  });
  return contents;
}

/** Topics as proposed: a page has a file, its sections and the pages below it. */
export interface Proposed {
  title: string;
  description?: string;
  sections?: { title: string; description?: string }[];
  /** The title of the page it stands below. */
  under?: string;
}

/** A file's name for a title, unlike those in `taken`. */
export function fileFor(title: string, taken: Set<string>): string {
  const base =
    title
      .normalize()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "page";
  for (let n = 1; ; n++) {
    const file = `${base}${n > 1 ? `-${n}` : ""}.md`;
    if (taken.has(file) || !pageFile(file)) continue;
    taken.add(file);
    return file;
  }
}

export const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
/** A title in a link, or before a colon. */
export const titleOf = (text: string) =>
  oneLine(text).replace(/[[\]]/g, "").replaceAll(": ", " – ");

/** The contents page of a new site. */
export function writeContents(
  title: string,
  sources: readonly string[],
  pages: Proposed[],
): string {
  const taken = new Set<string>();
  const said = (text?: string) => (text?.trim() ? `: ${oneLine(text)}` : "");
  const lines = [
    "---",
    "sources:",
    ...sources.map((s) => `  - ${JSON.stringify(s)}`),
    "when-files-change: rewrite",
    "---",
    `# ${oneLine(title)}`,
    "",
  ];
  // each page once: one that would stand below itself, or below none, stands at the top
  const left = new Set(pages);
  const add = (page: Proposed, indent: string) => {
    left.delete(page);
    lines.push(
      `${indent}- [${titleOf(page.title)}](${encodeURI(fileFor(page.title, taken))})${said(page.description)}`,
    );
    for (const s of page.sections ?? [])
      lines.push(`${indent}  - ${titleOf(s.title)}${said(s.description)}`);
    for (const below of pages)
      if (left.has(below) && below.under === page.title) add(below, `${indent}  `);
  };
  const titles = new Set(pages.map((p) => p.title));
  for (const page of pages) if (!page.under || !titles.has(page.under)) add(page, "");
  for (const page of pages) if (left.has(page)) add(page, "");
  return `${lines.join("\n")}\n`;
}
