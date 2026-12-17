// The wiki's index as pure functions (wiki.core's sections, search and citations, without its LLM
// pipeline): a document is split into sections (Markdown at its headings, text into paragraph
// chunks), each with its line range; a query ranks the sections by BM25 over their title and
// text; a citation names a section as `[[/<path>#<section>]]`, its path relative to the wiki.

/** A section of a document: `key` names it in a citation ("" for a Markdown preamble). */
export interface Section {
  key: string;
  title: string;
  /** 1-based, inclusive. */
  startLine: number;
  endLine: number;
  text: string;
}

/** A document of the index: its resource URI and its path in the wiki. */
export interface IndexedDoc {
  uri: string;
  path: string;
  sections: readonly Section[];
}

/** A section found by a query. */
export interface Hit {
  uri: string;
  path: string;
  key: string;
  title: string;
  startLine: number;
  endLine: number;
  score: number;
  snippet: string;
  /** The section's text. */
  text: string;
}

/** The longest text kept of a section; a plain text chunk's size. */
const SECTION_MAX = 8000;
const CHUNK = 1500;

const MARKDOWN = /\.(md|markdown)$/i;
const TEXT = /\.(md|markdown|txt|text)$/i;

/** Whether a file of the wiki is indexed: Markdown and text, never under a dot folder. */
export const indexable = (path: string) =>
  TEXT.test(path) && !path.split("/").some((part) => part.startsWith("."));

const basename = (path: string) => path.split("/").pop() ?? path;

/** A heading's key: its words, lower case, joined by hyphens. */
const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/[\s-]+/g, "-");

function markdownSections(path: string, lines: string[]): Section[] {
  const sections: Section[] = [];
  const seen = new Map<string, number>();
  let current: Omit<Section, "text" | "endLine"> & { body: string[] } = {
    key: "",
    title: basename(path),
    startLine: 1,
    body: [],
  };
  const close = (endLine: number) => {
    const text = current.body.join("\n").trim();
    // the preamble only when it says something; a heading is a section even when empty
    if (current.key !== "" || text)
      sections.push({
        key: current.key,
        title: current.title,
        startLine: current.startLine,
        endLine,
        text: text.slice(0, SECTION_MAX),
      });
  };
  let fence = false;
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const heading = fence ? null : /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!heading) {
      current.body.push(line);
      return;
    }
    close(i);
    const title = heading[2] ?? "";
    const base = slug(title) || "section";
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    current = { key: n === 1 ? base : `${base}-${n}`, title, startLine: i + 1, body: [] };
  });
  close(lines.length);
  return sections;
}

function textSections(path: string, lines: string[]): Section[] {
  const sections: Section[] = [];
  let start = 0;
  let body: string[] = [];
  let size = 0;
  const close = (end: number) => {
    const text = body.join("\n").trim();
    if (text)
      sections.push({
        key: `p${sections.length + 1}`,
        title: basename(path),
        startLine: start + 1,
        endLine: end,
        text: text.slice(0, SECTION_MAX),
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
  return sections;
}

/** A document's sections. */
export function sectionsOf(path: string, text: string): Section[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  return MARKDOWN.test(path) ? markdownSections(path, lines) : textSections(path, lines);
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

const STOP = new Set(
  "a an and are as at be by for from has have in is it its of on or that the this to was were will with".split(
    " ",
  ),
);

/** A text's words: lower case, letters and digits of any script, no stop words. */
export const tokens = (text: string): string[] =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !STOP.has(w));

const count = (words: string[]) => {
  const m = new Map<string, number>();
  for (const w of words) m.set(w, (m.get(w) ?? 0) + 1);
  return m;
};

/** The sections that match `query` best, at most `limit`: BM25 over the text, a title's words
 * counting twice. A section matching no word of the query is not a hit. */
export function rank(docs: readonly IndexedDoc[], query: string, limit: number): Hit[] {
  const terms = [...new Set(tokens(query))];
  if (!terms.length) return [];
  const all = docs.flatMap((d) =>
    d.sections.map((s) => {
      const words = [...tokens(s.text), ...tokens(s.title), ...tokens(s.title)];
      return { doc: d, section: s, tf: count(words), length: words.length };
    }),
  );
  if (!all.length) return [];
  const avg = all.reduce((n, x) => n + x.length, 0) / all.length || 1;
  const df = new Map(terms.map((t) => [t, all.filter((x) => x.tf.has(t)).length]));
  const k1 = 1.2;
  const b = 0.75;
  const scored = all.map((x) => {
    let score = 0;
    for (const t of terms) {
      const tf = x.tf.get(t) ?? 0;
      if (!tf) continue;
      const n = df.get(t) ?? 0;
      const idf = Math.log(1 + (all.length - n + 0.5) / (n + 0.5));
      score += (idf * tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * x.length) / avg));
    }
    return { ...x, score };
  });
  return scored
    .filter((x) => x.score > 0)
    .sort((p, q) => q.score - p.score || p.doc.path.localeCompare(q.doc.path))
    .slice(0, Math.max(0, limit))
    .map(({ doc, section, score }) => ({
      uri: doc.uri,
      path: doc.path,
      key: section.key,
      title: section.title,
      startLine: section.startLine,
      endLine: section.endLine,
      score: Math.round(score * 1000) / 1000,
      snippet: snippetOf(section.text, terms, 240),
      text: section.text,
    }));
}

/** The text around the first of `terms` found, at most `size` characters, `…` where it is cut. */
export function snippetOf(text: string, terms: readonly string[], size: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= size) return flat;
  const lower = flat.toLowerCase();
  const at = Math.min(
    ...terms.map((t) => lower.indexOf(t)).filter((i) => i >= 0),
    Number.POSITIVE_INFINITY,
  );
  const center = Number.isFinite(at) ? at : 0;
  const start = Math.max(0, Math.min(center - Math.floor(size / 3), flat.length - size));
  const end = Math.min(flat.length, start + size);
  return `${start > 0 ? "…" : ""}${flat.slice(start, end).trim()}${end < flat.length ? "…" : ""}`;
}

/** A section's citation: `[[/<path>#<key>]]`, its path relative to the wiki. */
export const citation = (path: string, key: string) => `[[/${path}${key ? `#${key}` : ""}]]`;

/** The citations a text holds, in order. */
export const parseCitations = (text: string): { path: string; key: string }[] =>
  [...text.matchAll(/\[\[\/([^\]#]+)(?:#([^\]]*))?\]\]/g)].map((m) => ({
    path: m[1] ?? "",
    key: m[2] ?? "",
  }));
