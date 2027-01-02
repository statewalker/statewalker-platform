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
  width: number;
  height: number;
  hasEOL: boolean;
}
interface Line {
  text: string;
  y: number;
  size: number;
  /** Where it ends, and that the library says so. */
  end: number;
  ended?: boolean;
}

/** How many marks' beginnings and ends are read, for each piece of text there may be. */
const MARKS = 4;
/** The mark of text that was recognized in a picture and laid over it (org.statewalker.pdf-tools,
 * src/layer.ts). */
const RECOGNIZED = "Recognized";
/** A recognized line is as high as its letters reach, so lines of one text differ: by less than this
 * they are of one size, and none is a heading. */
const NEAR = 1.5;

/** Recognized pieces of about one size get the size that most of them have. */
function evened(pieces: readonly Piece[]) {
  const sizes = pieces.filter(({ str }) => str.trim()).map(({ height }) => height);
  const usual = sizes.sort((a, b) => a - b).at((sizes.length - 1) >> 1) ?? 0;
  for (const piece of pieces)
    if (piece.height < usual * NEAR && usual < piece.height * NEAR) piece.height = usual;
}

/** The lines of a page, in the order the PDF draws them. */
function linesOf(pieces: readonly Piece[], toPage: readonly number[]): Line[] {
  const lines: Line[] = [];
  let line: Line | undefined;
  for (const { str, transform, width, height, hasEOL } of pieces) {
    // upwards on the page as it is shown: a page may be stored turned
    const [, , , , x = 0, up = 0] = transform;
    const y = -((toPage[1] ?? 0) * x + (toPage[3] ?? 1) * up + (toPage[5] ?? 0));
    const from = (toPage[0] ?? 1) * x + (toPage[2] ?? 0) * up + (toPage[4] ?? 0);
    if (str.trim()) {
      const size = Math.max(line?.size ?? 0, height);
      // words set one by one, as in recognized text, are said to end a line each: the next one
      // stands a space further
      const gap = from - (line?.end ?? 0);
      const goesOn = !line?.ended || (gap > -size / 4 && gap < size);
      if (line && (Math.abs(line.y - y) > size / 2 || !goesOn)) line = undefined;
      if (line?.ended) line.text += " ";
      if (!line) {
        line = { text: "", y, size: height, end: from };
        lines.push(line);
      }
      line.size = Math.max(line.size, height);
      line.end = from + width;
      line.ended = false;
    }
    if (line) line.text += str;
    if (line && hasEOL) line.ended = true;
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

/** A field on a page, as PDF.js says it. */
interface Widget {
  subtype?: string;
  fieldType?: string;
  fieldName?: string;
  /** What a person is told it is. */
  alternativeText?: string;
  fieldValue?: unknown;
  /** What a button stands for when it is pressed. */
  buttonValue?: unknown;
  exportValue?: unknown;
  checkBox?: boolean;
  radioButton?: boolean;
  options?: { exportValue?: string; displayValue?: string }[];
  password?: boolean;
  hidden?: boolean;
}

/** What is written in the fields of a page, each after the field's name: no text of the page holds
 * it. */
function answersOf(widgets: readonly Widget[]): string[] {
  const seen = new Set<string>();
  return widgets.flatMap((its) => {
    const { fieldType, fieldName = "", fieldValue: value, options = [] } = its;
    if (its.subtype !== "Widget" || its.hidden || its.password) return [];
    let said: string[] = [];
    if (fieldType === "Tx" && typeof value === "string") said = [value];
    else if (fieldType === "Ch")
      said = [value].flat().flatMap((one) => {
        if (typeof one !== "string") return [];
        return [options.find(({ exportValue }) => exportValue === one)?.displayValue ?? one];
      });
    else if (its.checkBox)
      said = value && value !== "Off" && value === its.exportValue ? ["✓"] : [];
    else if (its.radioButton && typeof value === "string" && value === its.buttonValue)
      said = [value];
    const text = said.join(", ").replace(/\s+/g, " ").trim();
    // a field may stand on a page several times
    if (!text || seen.has(fieldName)) return [];
    seen.add(fieldName);
    const label = (its.alternativeText || fieldName).replace(/\s+/g, " ").trim();
    return [label ? `${label}${/[:?]$/.test(label) ? "" : ":"} ${text}` : text];
  });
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
    let marked = 0;
    let size = 0;
    let paragraphs = 0;
    /** The pieces of text of a page. */
    const piecesOf = async (page: Page): Promise<Piece[]> => {
      const reader = page.streamTextContent({ includeMarkedContent: true }).getReader();
      const pieces: Piece[] = [];
      const recognized: Piece[] = [];
      /** The marks it is in. */
      const marks: (string | undefined)[] = [];
      try {
        for (;;) {
          onTime();
          const { value, done } = await file.guarded(reader.read());
          if (done) {
            evened(recognized);
            return pieces;
          }
          for (const item of value.items) {
            if (!("str" in item)) {
              // a tagged PDF has two for each piece, or some more: they are no text of it
              if (++marked > MARKS * limits.items) throw new Refused("too-large");
              if (item.type === "endMarkedContent") marks.pop();
              else marks.push((item as { tag?: string }).tag);
              continue;
            }
            size += item.str.length;
            if (++items > limits.items || size > MAX_TEXT) throw new Refused("too-large");
            pieces.push(item as Piece);
            if (marks.includes(RECOGNIZED)) recognized.push(item as Piece);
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
        onTime();
        for (const text of answersOf((await file.guarded(page.getAnnotations())) as Widget[])) {
          size += text.length;
          if (size > MAX_TEXT) throw new Refused("too-large");
          found.push({ text, size: 0, recognized: true });
        }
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
