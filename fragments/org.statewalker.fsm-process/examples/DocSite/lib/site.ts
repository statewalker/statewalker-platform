// The site's own logic, shared by DocSite's handlers and triggers: the table of contents' shape,
// page paths, and the link check (pure functions over the pages' text).

/** A table of contents item: the page `site/<id>.md`, and the prompt that writes it. */
export type TocItem = { id: string; title: string; topic: string; prompt: string };

export const TOPICS = ["architecture", "how-to", "tutorial", "commands", "agents"];

/** The table of contents, when it is well formed; otherwise why it is not. */
export function readToc(value: unknown): { toc: TocItem[] } | { problem: string } {
  if (!Array.isArray(value)) return { problem: "toc is not a list" };
  if (value.length < 8 || value.length > 10) {
    return { problem: `toc has ${value.length} sections; it needs 8 to 10` };
  }
  const seen = new Set<string>();
  for (const [i, item] of value.entries()) {
    const it = item as Partial<TocItem> | null;
    if (!it || typeof it !== "object") return { problem: `toc[${i}] is not an object` };
    for (const key of ["id", "title", "topic", "prompt"] as const) {
      if (typeof it[key] !== "string" || !it[key])
        return { problem: `toc[${i}].${key} is missing` };
    }
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(it.id as string) || it.id === "index") {
      return { problem: `toc[${i}].id "${it.id}" is not a lowercase slug other than "index"` };
    }
    if (seen.has(it.id as string)) return { problem: `toc[${i}].id "${it.id}" is used twice` };
    seen.add(it.id as string);
    if (!TOPICS.includes(it.topic as string)) {
      return { problem: `toc[${i}].topic "${it.topic}" is not one of ${TOPICS.join(", ")}` };
    }
  }
  for (const topic of TOPICS) {
    if (!value.some((it) => (it as TocItem).topic === topic)) {
      return { problem: `no section covers the topic "${topic}"` };
    }
  }
  return { toc: value as TocItem[] };
}

export const pagePath = (id: string) => `site/${id}.md`;
export const sharedPath = (id: string, ext: "md" | "json") => `sections/${id}.${ext}`;

/** The anchor of a heading, as GitHub makes it. */
export function slug(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[`*_~]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s/g, "-");
}

/** The anchors of a page: its headings' slugs, numbered on repeats as GitHub does. */
export function anchorsOf(text: string): Set<string> {
  const out = new Set<string>();
  const counts = new Map<string, number>();
  let fenced = false;
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const m = !fenced && /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const base = slug(m[1]);
    const n = counts.get(base) ?? 0;
    counts.set(base, n + 1);
    out.add(n ? `${base}-${n}` : base);
  }
  return out;
}

/** The Markdown links of a text outside code: their targets. */
export function linksOf(text: string): string[] {
  const out: string[] = [];
  let fenced = false;
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const bare = line.replace(/`[^`]*`/g, "");
    for (const m of bare.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) out.push(m[1]);
  }
  return out;
}

/** The files a page cites in its `## Sources` list. */
export function sourcesOf(text: string): string[] {
  const at = text.search(/^##\s+Sources\s*$/m);
  if (at < 0) return [];
  const out: string[] = [];
  for (const line of text.slice(at).split("\n").slice(1)) {
    if (/^#{1,2}\s/.test(line)) break;
    const m = /^\s*[-*]\s+`([^`]+)`/.exec(line);
    if (m) out.push(m[1].replace(/^\.\//, ""));
  }
  return out;
}

export type BrokenLink = { page: string; link: string; why: string };
export type LinkReport = { checked: number; broken: BrokenLink[] };

/**
 * Checks the links of the site's pages (`site/<name>.md` by file name): each link to a page must
 * name one, each anchor one of its headings; each cited source must be one the agents saw.
 */
export function checkLinks(pages: Record<string, string>, known: Set<string>): LinkReport {
  const anchors = new Map(Object.entries(pages).map(([name, text]) => [name, anchorsOf(text)]));
  const broken: BrokenLink[] = [];
  let checked = 0;
  for (const [page, text] of Object.entries(pages)) {
    for (const link of linksOf(text)) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(link)) continue; // http:, mailto: …: outside the site
      checked++;
      const [file, anchor] = link.split("#", 2);
      const target = file ? file.replace(/^\.\//, "") : page;
      if (!anchors.has(target)) {
        broken.push({ page, link, why: `no page ${target}` });
      } else if (anchor && !anchors.get(target)?.has(anchor)) {
        broken.push({ page, link, why: `${target} has no heading #${anchor}` });
      }
    }
    for (const cited of sourcesOf(text)) {
      checked++;
      if (!known.has(cited)) broken.push({ page, link: cited, why: "not a file the agents saw" });
    }
  }
  return { checked, broken };
}
