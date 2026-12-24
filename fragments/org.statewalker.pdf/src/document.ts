// A PDF file as a document: a section for each page, its text put back into paragraphs, headings and
// lists by where it stands and how large it is, since a PDF says none of it. Read with PDF.js
// (unpdf's build, for every host), loaded with the first PDF read. A PDF is untrusted: its time, its
// pages and its text are bounded here, and what one of its streams unpacks to in the library itself
// (patches/unpdf.patch).

import type { ContentBlock, ContentDocument } from "@statewalker/system.files/api";
import {
  blocksToMarkdown,
  documentOf,
  MAX_CONTENT,
  type SectionSource,
  MAX_TITLE as TITLE,
  Unreadable,
} from "@statewalker/system.files/content";

/** The most read of one PDF: bytes, pages, pieces of text, milliseconds. A test lowers them. */
export const LIMITS = { size: 100 * 1024 * 1024, pages: 5000, items: 500_000, time: 20_000 };

/** The most entries of the outline looked at, for the pages' titles. */
const OUTLINE = 1000;

/** A piece of text as PDF.js gives it. */
interface Piece {
  str: string;
  /** Its matrix: the size and the slant, then x and y from the page's foot. */
  transform: number[];
  height: number;
  hasEOL: boolean;
}
interface Line {
  text: string;
  y: number;
  size: number;
}
interface Paragraph {
  text: string;
  size: number;
  list?: "bullet" | "number";
  /** A list item's text without its sign; a heading keeps the whole. */
  bare?: string;
}

/** The lines of a page, in the order the PDF draws them. */
function linesOf(pieces: readonly Piece[], toPage: readonly number[]): Line[] {
  const lines: Line[] = [];
  let line: Line | undefined;
  for (const { str, transform, height, hasEOL } of pieces) {
    // upwards on the page as it is shown: a page may be stored turned
    const [, , , , x = 0, up = 0] = transform;
    const y = -((toPage[1] ?? 0) * x + (toPage[3] ?? 1) * up + (toPage[5] ?? 0));
    if (str.trim()) {
      if (line && Math.abs(line.y - y) > Math.max(line.size, height) / 2) line = undefined;
      if (!line) {
        line = { text: "", y, size: height };
        lines.push(line);
      }
      line.size = Math.max(line.size, height);
    }
    if (line) line.text += str;
    if (hasEOL) line = undefined;
  }
  for (const each of lines) each.text = each.text.replace(/\s+/g, " ").trim();
  return lines.filter(({ text }) => text);
}

const BULLET = /^[•‣▪◦●○∙·–—*-] +(?=\S)/;
const NUMBER = /^(\d{1,3})[.)] +(?=\S)/;

/** Lines close to each other and of one size, as paragraphs. */
function paragraphsOf(lines: readonly Line[]): Paragraph[] {
  const found: Paragraph[] = [];
  /** The lines of the last paragraph: joined once, however many. */
  let parts: string[] = [];
  let before: Line | undefined;
  /** The number of the list's last item. */
  let counted = 0;
  const close = () => {
    const last = found.at(-1);
    if (!last) return;
    last.text = parts.join("");
    if (last.list) last.bare = last.text.replace(last.list === "bullet" ? BULLET : NUMBER, "");
  };
  for (const line of lines) {
    const bullet = BULLET.test(line.text);
    const number = bullet ? 0 : Number(NUMBER.exec(line.text)?.[1] ?? 0);
    const gap = before ? before.y - line.y : 0;
    const joined =
      before &&
      !bullet &&
      !number &&
      Math.abs(before.size - line.size) < 0.5 &&
      gap > 0 &&
      gap < line.size * 1.75;
    if (joined) {
      const tail = parts.at(-1) ?? "";
      // a word cut at the end of its line
      if (/\p{L}-$/u.test(tail.slice(-3)) && /^\p{Ll}/u.test(line.text))
        parts.splice(-1, 1, tail.slice(0, -1), line.text);
      else parts.push(" ", line.text);
    } else {
      close();
      parts = [line.text];
      // Markdown counts a list itself: a number that does not go on from 1 stays in the text
      const listed = number > 0 && number === counted + 1;
      counted = listed ? number : number === 1 ? 1 : 0;
      found.push({
        text: "",
        size: line.size,
        ...(bullet ? { list: "bullet" } : listed || number === 1 ? { list: "number" } : {}),
      });
    }
    before = line;
  }
  close();
  return found;
}

/** The levels of the sizes larger than most of the text's; the largest is the first. */
function headingLevels(pages: readonly Paragraph[][]): (p: Paragraph) => number | undefined {
  const sizes = new Map<number, number>();
  const half = (size: number) => Math.round(size * 2) / 2;
  for (const { text, size } of pages.flat())
    sizes.set(half(size), (sizes.get(half(size)) ?? 0) + text.length);
  const body = [...sizes].reduce((a, b) => (b[1] > a[1] ? b : a), [0, 0])[0];
  const large = [...sizes.keys()].filter((size) => size >= body * 1.15).sort((a, b) => b - a);
  const levels = new Map(large.map((size, i) => [size, Math.min(i + 1, 6)]));
  return ({ text, size }) => (text.length > TITLE ? undefined : levels.get(half(size)));
}

const blockOf = (p: Paragraph, heading: number | undefined, key: () => string): ContentBlock => ({
  _type: "block",
  _key: key(),
  style: heading ? `h${heading}` : "normal",
  ...(p.list && !heading ? { listItem: p.list, level: 1 } : {}),
  markDefs: [],
  children: [
    { _type: "span", _key: key(), text: heading ? p.text : (p.bare ?? p.text), marks: [] },
  ],
});

type Pdf = Awaited<ReturnType<typeof import("unpdf")["getDocumentProxy"]>>;

/** The title the outline gives each page: its first entry there. */
async function outlineTitles(pdf: Pdf, onTime: () => void): Promise<Map<number, string>> {
  const titles = new Map<number, string>();
  const entries = [...((await pdf.getOutline()) ?? [])];
  for (let i = 0; i < entries.length && i < OUTLINE; i++) {
    onTime();
    const entry = entries[i];
    if (!entry) continue;
    entries.push(...entry.items.slice(0, OUTLINE));
    try {
      const target =
        typeof entry.dest === "string" ? await pdf.getDestination(entry.dest) : entry.dest;
      const page = Array.isArray(target) ? target[0] : undefined;
      const at = typeof page === "number" ? page : page && (await pdf.getPageIndex(page));
      const title = entry.title.replace(/\s+/g, " ").trim().slice(0, TITLE);
      if (typeof at === "number" && title && !titles.has(at + 1)) titles.set(at + 1, title);
    } catch {
      // an entry that leads nowhere titles nothing
    }
  }
  return titles;
}

/** The document in `bytes`; throws `Unreadable` when there is none to read. */
export async function pdfDocument(bytes: Uint8Array, limits = LIMITS): Promise<ContentDocument> {
  if (bytes.length > limits.size) throw new Unreadable("too-large");
  const until = Date.now() + limits.time;
  const onTime = () => {
    if (Date.now() > until) throw new Unreadable("too-large");
  };
  const { getDocumentProxy } = await import("unpdf");
  let pdf: Pdf | undefined;
  try {
    // PDF.js takes the bytes for itself: a copy
    pdf = await getDocumentProxy(bytes.slice(), { verbosity: 0 });
    if (pdf.numPages > limits.pages) throw new Unreadable("too-large");
    const pages: Paragraph[][] = [];
    let items = 0;
    let size = 0;
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const reader = page.streamTextContent().getReader();
      const pieces: Piece[] = [];
      try {
        for (;;) {
          onTime();
          const { value, done } = await reader.read();
          if (done) break;
          for (const item of value.items) {
            if (!("str" in item)) continue;
            size += item.str.length;
            if (++items > limits.items || size > MAX_CONTENT) throw new Unreadable("too-large");
            pieces.push(item as Piece);
          }
        }
      } catch (e) {
        reader.cancel(e).catch(() => {});
        throw e;
      }
      pages.push(paragraphsOf(linesOf(pieces, page.getViewport({ scale: 1 }).transform)));
      page.cleanup();
      // the host does its other work between two pages
      await new Promise((next) => setTimeout(next, 0));
    }
    const titles = await outlineTitles(pdf, onTime);
    const levelOf = headingLevels(pages);
    return documentOf(
      pages.flatMap((page, i): SectionSource[] => {
        // a page of pictures only
        if (!page.length) return [];
        const blocks = (key: () => string) => page.map((p) => blockOf(p, levelOf(p), key));
        const heading = page.find(levelOf)?.text;
        return [
          {
            key: `page-${i + 1}`,
            title: titles.get(i + 1) ?? heading ?? String(i + 1),
            level: 1,
            place: { page: i + 1 },
            blocks,
            markdown() {
              let n = 0;
              return blocksToMarkdown(blocks(() => `${n++}`));
            },
          },
        ];
      }),
    );
  } catch (e) {
    if (e instanceof Unreadable) throw e;
    throw new Unreadable((e as Error)?.name === "PasswordException" ? "protected" : "damaged");
  } finally {
    await pdf?.loadingTask.destroy().catch(() => {});
  }
}
