// An OpenDocument file's content: a text's paragraphs with their headings, lists, bold, italic and
// links, its tables and footnotes; a spreadsheet's sheets; a presentation's slides. Deleted text and
// comments are left out.

import { TooLarge } from "@statewalker/fragment.compare/archive";
import { attribute, decode, type Tag, tagsOf } from "@statewalker/fragment.compare/xml";
import type { ContentDocument } from "@statewalker/system.files/api";
import { documentOf } from "@statewalker/system.files/content";
import { type Sheet, workbookDocument } from "./grid.js";
import {
  Budget,
  byHeadings,
  type Item,
  LIMIT,
  linkOf,
  marked,
  Paragraphs,
  type Source,
  Tables,
  textOf,
} from "./model.js";
import { type Slide, slideSections } from "./slides.js";

const PART = "content.xml";

const count = (tag: string, name: string) =>
  Math.max(1, Math.floor(Number(attribute(tag, name) ?? 1)) || 1);

/** The marks of each style of text, the styles of a title, and the lists that are numbered
 * (`<list style>/<level>`): the document's own styles, then those it was given as it was written. */
function stylesOf({ archive }: Source) {
  const marks = new Map<string, string[]>();
  const titles = new Set(["Title"]);
  const numbered = new Set<string>();
  for (const part of ["styles.xml", PART]) {
    let style: string | undefined;
    let list = "";
    for (const { name, tag, opens, closes } of tagsOf(archive, part)) {
      if (name === "office:body") break;
      if (name === "style:style") {
        const its = opens ? attribute(tag, "style:name") : undefined;
        if (its !== undefined && attribute(tag, "style:parent-style-name") === "Title")
          titles.add(its);
        style = closes ? undefined : its;
      } else if (!opens) continue;
      else if (name === "style:text-properties" && style !== undefined) {
        let its: string[] = [];
        if (attribute(tag, "fo:font-weight") === "bold") its = marked(its, "strong");
        if (attribute(tag, "fo:font-style") === "italic") its = marked(its, "em");
        if (!/^(none)?$/.test(attribute(tag, "style:text-line-through-style") ?? ""))
          its = marked(its, "strike-through");
        if (its.length) marks.set(style, its);
      } else if (name === "text:list-style") list = attribute(tag, "style:name") ?? "";
      else if (name === "text:list-level-style-number")
        numbered.add(`${list}/${attribute(tag, "text:level") ?? "1"}`);
    }
  }
  return { marks, titles, numbered };
}

/** Elements left out with all they hold. */
const SKIP =
  /^(text:tracked-changes|office:annotation|text:note-citation|text:page-number|text:table-of-content|office:forms|svg:title|svg:desc)$/;

/** Reads the text of paragraphs, their marks and links, as their tags come. */
class Text {
  readonly paragraphs: Paragraphs;
  readonly #source: Source;
  readonly #marks: Map<string, string[]>;
  /** The marks and the link of each open span. */
  readonly #spans: { marks: string[]; href?: string }[] = [];
  constructor(source: Source, marks: Map<string, string[]>) {
    this.#source = source;
    this.#marks = marks;
    this.paragraphs = new Paragraphs(source.budget);
  }
  /** Takes what `tag` says of the open paragraph's text, and the words after it. */
  take({ name, tag, opens, closes, words }: Tag): void {
    const p = this.paragraphs.now;
    if (!p) return;
    const now = this.#spans.at(-1);
    if (name === "text:span" || name === "text:a") {
      if (opens && !closes) {
        let marks = now?.marks ?? [];
        for (const mark of this.#marks.get(attribute(tag, "text:style-name") ?? "") ?? [])
          marks = marked(marks, mark);
        const href = name === "text:a" ? linkOf(attribute(tag, "xlink:href")) : now?.href;
        this.#spans.push({ marks, ...(href ? { href } : {}) });
      } else if (!opens) this.#spans.pop();
    } else if (opens && name === "text:s") {
      // spaces in a row say nothing, however many
      this.#add(" ");
    } else if (opens && name === "text:tab") this.#add("\t");
    else if (opens && name === "text:line-break") this.#add("\n");
    if (words) this.#add(decode(words).replace(/\s+/g, " "));
  }
  #add(text: string) {
    const now = this.#spans.at(-1);
    this.#source.archive.tick(text.length);
    this.paragraphs.add(text, now?.marks, now?.href);
  }
}

const isParagraph = (name: string) => name === "text:p" || name === "text:h";

function text(source: Source): ContentDocument {
  const { archive, budget } = source;
  const { marks, titles, numbered } = stylesOf(source);
  const reader = new Text(source, marks);
  const tables = new Tables(budget);
  const found: Item[] = [];
  const notes: Item[] = [];
  /** The styles of the open lists, one inside another. */
  const lists: string[] = [];
  let skipped = 0;
  let note = 0;
  let body = false;
  for (const at of tagsOf(archive, PART)) {
    const { name, tag, opens, closes } = at;
    if (name === "office:body") body = !closes;
    if (!body) continue;
    if (SKIP.test(name) && opens !== closes) {
      skipped = Math.max(0, skipped + (opens ? 1 : -1));
      // the words after its end are the paragraph's again
      if (!skipped) reader.take({ ...at, name: "" });
      continue;
    }
    if (skipped) continue;
    if (isParagraph(name)) {
      if (opens) {
        const p = reader.paragraphs.start();
        if (name === "text:h") p.heading = Math.min(count(tag, "text:outline-level"), 6);
        else if (titles.has(attribute(tag, "text:style-name") ?? "") && !note) p.heading = 1;
        else if (lists.length && !note) {
          p.level = Math.min(lists.length, 9);
          p.list = numbered.has(`${lists.at(-1)}/${lists.length}`) ? "number" : "bullet";
        }
      }
      if (closes) {
        const p = reader.paragraphs.end();
        if (p && note) notes.push(p);
        else if (p && !tables.put(p)) found.push(p);
      }
    } else if (name === "text:note") note = Math.max(0, note + (closes ? (opens ? 0 : -1) : 1));
    else if (name === "text:list") {
      // a list inside another has the style of the outer one, unless it names its own
      if (opens && !closes) {
        budget.item();
        lists.push(attribute(tag, "text:style-name") ?? lists.at(-1) ?? "");
      } else if (!opens) lists.pop();
    } else if (name === "table:table") {
      if (opens) tables.start();
      if (closes) {
        const table = tables.end();
        if (table) found.push(table);
      }
    } else if (name === "table:table-row" && opens) tables.row();
    else if (/^table:(covered-)?table-cell$/.test(name)) {
      if (opens) tables.cell();
      if (closes) tables.endCell();
    }
    reader.take(at);
  }
  if (notes.length) found.push({ spans: [{ text: "Footnotes" }], heading: 1 }, ...notes);
  return byHeadings(source.name, found);
}

const spreadsheet = (source: Source): ContentDocument =>
  workbookDocument(openSheets(source), source.budget);

/** The sheets' cells, as the content says them. */
export function openSheets(source: Source): Sheet[] {
  const { archive, budget } = source;
  // what a cell says counts where it is written out, once for each time it is repeated; what is read
  // of one row, and what its cells then hold, are bounded as a document is
  const readRow = () => new Text({ ...source, budget: new Budget() }, new Map());
  let reader = readRow();
  let held = new Budget();
  const sheets: Sheet[] = [];
  let sheet: Sheet | undefined;
  let cells = new Map<number, string>();
  let at = 1;
  let rowCount = 1;
  let column = 0;
  let cellCount = 1;
  let lines: string[] = [];
  let date: string | undefined;
  let skipped = 0;
  for (const next of tagsOf(archive, PART)) {
    const { name, tag, opens, closes } = next;
    if (SKIP.test(name) && opens !== closes) skipped = Math.max(0, skipped + (opens ? 1 : -1));
    if (skipped) continue;
    if (name === "table:table") {
      if (opens) {
        budget.item();
        sheet = { name: attribute(tag, "table:name") ?? "", rows: [] };
        sheets.push(sheet);
        at = 1;
      }
    } else if (name === "table:table-row") {
      if (opens) {
        reader = readRow();
        held = new Budget();
        cells = new Map();
        column = 0;
        rowCount = count(tag, "table:number-rows-repeated");
      }
      if (closes) {
        // an empty row stands for all that follow; one that says something is there as often as told
        let size = 0;
        for (const words of cells.values()) size += words.length;
        if (cells.size && sheet)
          for (let i = 0; i < rowCount; i++) {
            budget.item(cells.size);
            budget.text(size);
            sheet.rows.push({ at: at + i, cells });
          }
        at += rowCount;
      }
    } else if (/^table:(covered-)?table-cell$/.test(name)) {
      if (opens) {
        cellCount = count(tag, "table:number-columns-repeated");
        date = attribute(tag, "office:date-value")?.slice(0, 40);
        lines = [];
      }
      if (closes) {
        const words = date ? date.replace("T", " ").replace(/ 00:00:00.*$/, "") : lines.join("\n");
        held.text(words.length);
        if (words.trim()) {
          // a row that repeats a cell without end
          if (cells.size + cellCount > LIMIT.items) throw new TooLarge();
          for (let i = 0; i < cellCount; i++) cells.set(column + i, words);
        }
        column += cellCount;
      }
    } else if (isParagraph(name)) {
      if (opens) reader.paragraphs.start();
      if (closes) {
        const p = reader.paragraphs.end();
        if (p) lines.push(textOf(p));
      }
    }
    reader.take(next);
  }
  return sheets;
}

function presentation(source: Source): ContentDocument {
  const { archive, budget } = source;
  const { marks } = stylesOf(source);
  const reader = new Text(source, marks);
  const tables = new Tables(budget);
  const slides: Slide[] = [];
  let slide: Slide | undefined;
  let inNotes = false;
  let title = false;
  let skipped = 0;
  for (const at of tagsOf(archive, PART)) {
    const { name, tag, opens, closes } = at;
    if (SKIP.test(name) && opens !== closes) skipped = Math.max(0, skipped + (opens ? 1 : -1));
    if (skipped) continue;
    if (name === "draw:page" && opens) {
      budget.item();
      slide = { title: [], items: [], notes: [] };
      slides.push(slide);
    } else if (name === "presentation:notes") inNotes = !closes;
    else if (name === "draw:frame")
      title = !closes && attribute(tag, "presentation:class") === "title";
    else if (name === "table:table") {
      if (opens) tables.start();
      if (closes) {
        const table = tables.end();
        if (table) slide?.items.push(table);
      }
    } else if (name === "table:table-row" && opens) tables.row();
    else if (/^table:(covered-)?table-cell$/.test(name)) {
      if (opens) tables.cell();
      if (closes) tables.endCell();
    } else if (isParagraph(name)) {
      if (opens) reader.paragraphs.start();
      if (closes) {
        const p = reader.paragraphs.end();
        if (p && !tables.put(p))
          (inNotes ? slide?.notes : title ? slide?.title : slide?.items)?.push(p);
      }
    }
    reader.take(at);
  }
  return documentOf(slideSections(slides));
}

/** The document of an OpenDocument file; undefined for one of another kind (a drawing). */
export function openDocument(given: Source): ContentDocument | undefined {
  // read once: for its kind, its styles and its content
  const content = given.archive.read(PART);
  const read = (part: string) => (part === PART ? content : given.archive.read(part));
  const source = { ...given, archive: { ...given.archive, read } };
  for (const { name } of tagsOf(source.archive, PART)) {
    if (name === "office:text") return text(source);
    if (name === "office:spreadsheet") return spreadsheet(source);
    if (name === "office:presentation") return presentation(source);
  }
  return undefined;
}
