// The text of a PDF: its pages' paragraphs, put back from where each piece of text stands and how
// large it is, since a PDF says none of it. It runs in a Worker of its own (worker.ts), with PDF.js
// (unpdf's build, for every host): a crafted PDF can keep PDF.js busy without end, and only the
// Worker's end stops it. What a stream unpacks to is bounded in the library (patches/unpdf.patch).

import { openPdf, type PdfFile, type RangeFile } from "@statewalker/fragment.ocr/ranges-worker";
import type { UnreadableReason } from "@statewalker/system.files/api";
import { type Limits, MAX_TEXT, type PdfPages, type PdfParagraph, TITLE } from "./pages.js";

/** Why a PDF has no text to read. */
export class Refused extends Error {
  constructor(readonly reason: UnreadableReason) {
    super(reason);
  }
}

/** The most entries of the outline looked at, for the pages' titles. */
const OUTLINE = 1000;

type Page = Awaited<ReturnType<Awaited<ReturnType<PdfFile["fresh"]>>["getPage"]>>;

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
function paragraphsOf(lines: readonly Line[]): PdfParagraph[] {
  const found: PdfParagraph[] = [];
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

/** The title the outline gives each page: its first entry there. */
async function outlineTitles(file: PdfFile, onTime: () => void): Promise<Map<number, string>> {
  const titles = new Map<number, string>();
  const pdf = await file.fresh();
  const entries = [...((await file.guarded(pdf.getOutline())) ?? [])];
  for (let i = 0; i < entries.length && i < OUTLINE; i++) {
    onTime();
    const entry = entries[i];
    if (!entry) continue;
    entries.push(...entry.items.slice(0, OUTLINE));
    try {
      const target =
        typeof entry.dest === "string"
          ? await file.guarded(pdf.getDestination(entry.dest))
          : entry.dest;
      const page = Array.isArray(target) ? target[0] : undefined;
      const at =
        typeof page === "number" ? page : page && (await file.guarded(pdf.getPageIndex(page)));
      const title = entry.title.replace(/\s+/g, " ").trim().slice(0, TITLE);
      if (typeof at === "number" && title && !titles.has(at + 1)) titles.set(at + 1, title);
    } catch {
      // an entry that leads nowhere titles nothing
    }
  }
  return titles;
}

/** The pages of a PDF, its pictures left where they are; throws `Refused` when there is none to
 * read. */
export async function pagesOf(stored: RangeFile, limits: Limits): Promise<PdfPages> {
  if (stored.size > limits.size) throw new Refused("too-large");
  let until = Date.now() + limits.time;
  const onTime = () => {
    if (!waits && Date.now() > until) throw new Refused("too-large");
  };
  // the time its storage takes is no time of the PDF's
  let waits = 0;
  let since = 0;
  const source: RangeFile = {
    size: stored.size,
    async get(start, end) {
      if (!waits++) since = Date.now();
      try {
        return await stored.get(start, end);
      } finally {
        if (!--waits) until += Date.now() - since;
      }
    },
  };
  // no picture is asked for (patches/unpdf.patch)
  const file = openPdf(source, { maxImageSize: 0 });
  try {
    const { numPages } = await file.fresh();
    if (numPages > limits.pages) throw new Refused("too-large");
    const pages: PdfParagraph[][] = [];
    let items = 0;
    let size = 0;
    let paragraphs = 0;
    /** The pieces of text of a page. */
    const piecesOf = async (page: Page): Promise<Piece[]> => {
      const reader = page.streamTextContent().getReader();
      const pieces: Piece[] = [];
      try {
        for (;;) {
          onTime();
          const { value, done } = await file.guarded(reader.read());
          if (done) return pieces;
          for (const item of value.items) {
            if (!("str" in item)) continue;
            size += item.str.length;
            if (++items > limits.items || size > MAX_TEXT) throw new Refused("too-large");
            pieces.push(item as Piece);
          }
        }
      } catch (e) {
        reader.cancel(e).catch(() => {});
        throw e;
      }
    };
    let damaged: unknown;
    let read = 0;
    for (let n = 1; n <= numPages; n++) {
      onTime();
      const pdf = await file.fresh();
      try {
        const page = await file.guarded(pdf.getPage(n));
        const pieces = await piecesOf(page);
        const found = paragraphsOf(linesOf(pieces, page.getViewport({ scale: 1 }).transform));
        paragraphs += found.length;
        if (paragraphs > limits.paragraphs) throw new Refused("too-large");
        pages.push(found);
        page.cleanup();
        read++;
      } catch (e) {
        if (e instanceof Refused || file.lost()) throw e;
        // the other pages can be read: this one has no text
        damaged = e;
        pages.push([]);
      }
    }
    if (damaged && !read) throw damaged;
    const titles = await outlineTitles(file, onTime);
    return { pages, titles: [...titles] };
  } catch (e) {
    if (e instanceof Refused) throw e;
    throw new Refused((e as Error)?.name === "PasswordException" ? "protected" : "damaged");
  } finally {
    await file.close();
  }
}
