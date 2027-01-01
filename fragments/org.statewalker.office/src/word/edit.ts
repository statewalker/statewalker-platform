// A Word document changed as an agent asks: words, paragraphs, tables and cells, found by the
// sections and the words its reader gave (../content/word.ts). Each change is made in the text of
// the part itself, so all else stays as it is, byte for byte; one that would lose something no
// reader sees (a comment, a field, a picture) is refused with what it would lose.

import type {
  ChangedPlace,
  ContentBlock,
  DocumentEdit,
  DocumentLook,
  EditedDocument,
  Pictures,
} from "@statewalker/system.files/api";
import { markdownDocument, NotEdited, Unreadable } from "@statewalker/system.files/content";
import {
  Budget,
  isTable,
  type Paragraph,
  type Part,
  partsOf,
  type Table,
} from "../content/model.js";
import { BODY, type Style, stylesOf, wordItems } from "../content/word.js";
import { cutsField, heldBy, openMarks, sectionIn } from "./loss.js";
import { Lists, Styles, WordFile } from "./package.js";
import {
  differences,
  type Fixed,
  InTheWay,
  places,
  plain,
  type Reader,
  reader,
  rewrite,
  runText,
  type Words,
} from "./text.js";
import {
  above,
  attr,
  type El,
  kid,
  moved,
  type Splice,
  source,
  spliced,
  tagOf,
  treeOf,
  within,
} from "./tree.js";
import { anchorsOf, type ListOn, type Look, NEW_PAGE, type Writing, written } from "./write.js";

const FIXED: Record<Fixed, string> = {
  field: "text that Word works out (a field, such as a table of contents or a reference)",
  binding: "a content control that shows a value kept elsewhere in the file",
  control: "a content control that is locked",
  shape: "a drawn shape, which keeps a second copy of its text",
  break: "a page or column break; name the words before and after it in two edits",
};

/** A part of the document as it is now. */
interface Now {
  part: string;
  xml: string;
  root: El;
  reader: Reader;
  /** The elements an item may begin at, by their places. */
  at: Map<number, El>;
}

export async function editWord(
  name: string,
  bytes: Uint8Array,
  edits: readonly DocumentEdit[],
  picture: Pictures,
): Promise<EditedDocument> {
  const file = WordFile.open(bytes);
  if (file.signed) throw new NotEdited("cannot-change", { edit: 1, what: "a signed document" });
  const editor = new Editor(name, file, picture);
  for (const [i, edit] of edits.entries()) {
    try {
      await editor.make(edit, i + 1);
    } catch (e) {
      if (e instanceof InTheWay)
        throw new NotEdited("cannot-change", { edit: i + 1, what: FIXED[e.by] });
      throw e;
    }
  }
  return { bytes: editor.file.bytes(), places: editor.places, left: editor.left };
}

/** A new Word document that says what `markdown` does. */
export async function makeWord(
  name: string,
  markdown: string,
  picture: Pictures,
  { chapters = false }: DocumentLook = {},
): Promise<{ bytes: Uint8Array; left: string[] }> {
  const editor = new Editor(name, WordFile.empty(), picture);
  const blocks = blocksOf(markdown);
  await editor.fill(
    chapters
      ? blocks.map((b, i) => (i && b.style === "h1" ? { ...b, [NEW_PAGE]: true } : b))
      : blocks,
  );
  return { bytes: editor.file.bytes(), left: editor.left };
}

const blocksOf = (markdown: string): ContentBlock[] =>
  markdownDocument("", markdown.replace(/\r\n?/g, "\n")).blocks();
/** The words of a Markdown text, for one who gives them with its signs; undefined where it says
 * more than words, or words that its reader leaves out (`<name>`). */
function wordsOf(markdown: string): string | undefined {
  const blocks = blocksOf(markdown);
  const spans = blocks.map((b) => (b._type === "block" ? (b.children as Span[]) : undefined));
  if (!spans.every((of) => of?.every((c) => c._type === "span"))) return undefined;
  const words = spans.map((of) => (of as Span[]).map((c) => c.text ?? "").join("")).join("\n");
  // an address and an item's number are signs too
  const said = markdown.replace(/\]\([^)]*\)/g, "]").replace(/^\s*\d+[.)]\s/gm, "");
  return letters(said) === letters(words) ? words : undefined;
}
type Span = { _type?: string; text?: string };

/** Why words given with signs of Markdown are not replaced. */
export const SIGNS =
  "words given with Markdown signs, for which `new` is not words alone; give `old` and `new` without the signs";
/** How words are looked for: as they are written, else with plain spaces and quotes, else without
 * the signs of Markdown; `next` is what takes their place, undefined when it is not words alone. */
export function waysToAsk(old: string, next: string) {
  const ways: { old: string; next?: string; look: (text: string) => string }[] = [
    { old, next, look: (text) => text },
    { old: plain(old), next, look: plain },
  ];
  const [bare, bareNext] = [wordsOf(old), wordsOf(next)];
  if (bare !== undefined && bare !== old && bare.trim())
    ways.push({
      old: plain(bare),
      ...(bareNext === undefined ? {} : { next: bareNext }),
      look: plain,
    });
  return ways;
}
const letters = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, "");

class Editor {
  readonly file: WordFile;
  readonly places: ChangedPlace[] = [];
  readonly left: string[] = [];
  readonly #name: string;
  readonly #picture: Pictures;
  /** The sections as they were read, by their keys: where each one's heading is now. A change
   * moves them, and leaves them their keys. */
  readonly #sections = new Map<string, { part: string; at: number } | undefined>();
  #parts: Part[] = [];
  readonly #now = new Map<string, Now>();
  #styles: Styles | undefined;
  #lists: Lists | undefined;

  constructor(name: string, file: WordFile, picture: Pictures) {
    this.#name = name;
    this.file = file;
    this.#picture = picture;
    this.#read();
    for (const { head, body } of this.#parts) {
      const at = body[0]?.at;
      // the section before the first heading begins where the text does
      this.#sections.set(
        head.key,
        head.level && at !== undefined ? { part: body[0]?.part ?? BODY, at } : undefined,
      );
    }
  }

  /** Reads the document as its reader does, for the change that comes. */
  #read(): void {
    const { archive } = this.file;
    this.#parts = partsOf(
      this.#name,
      wordItems({ archive, budget: new Budget(), name: this.#name }),
    );
  }

  /** The part `part` as it is now. */
  #at(part: string): Now {
    const known = this.#now.get(part);
    if (known) return known;
    const xml = this.file.text(part);
    const root = treeOf(xml, this.file.tick);
    const at = new Map<number, El>();
    for (const el of within(root)) if (/^w:(p|tbl|tc)$/.test(el.name)) at.set(el.at, el);
    const now = { part, xml, root, reader: reader(xml, root), at };
    this.#now.set(part, now);
    return now;
  }

  /** Writes `splices` into a part; the sections move with their headings. */
  #write(now: Now, splices: readonly Splice[]): void {
    if (!splices.length) return;
    for (const [key, section] of this.#sections) {
      if (section?.part !== now.part) continue;
      // a heading taken out leaves its section none, whatever is in its place now
      const gone = splices.some(({ from, to }) => from === section.at && to > from);
      this.#sections.set(key, { ...section, at: gone ? -1 : moved(section.at, splices) });
    }
    this.file.write(now.part, spliced(now.xml, splices));
    this.#now.delete(now.part);
    this.#read();
  }

  // ---- where ---------------------------------------------------------------------------------

  /** The section `key` names, or all of them. */
  #sectionsAt(key: string | undefined, edit: number): Part[] {
    if (key === undefined) return this.#parts;
    const was = this.#sections.get(key);
    const found = was
      ? this.#parts.find(
          ({ body: [first] }) => first?.at === was.at && (first.part ?? BODY) === was.part,
        )
      : // one that begins with no heading, or that a change before this one added
        this.#parts.find(({ head }) => head.key === key);
    if (!found) throw new NotEdited("edit-section", { edit, section: key });
    return [found];
  }

  *#paragraphs(
    parts: readonly Part[],
  ): Generator<{ now: Now; words: Words; part: Part; item: Paragraph }> {
    for (const part of parts)
      for (const item of part.body) {
        const now = this.#at(item.part ?? BODY);
        const all = isTable(item)
          ? // each once: a table in a cell gives the cell its text
            item.rows.flat(2)
          : [item];
        for (const p of all) {
          const el = p.at === undefined ? undefined : now.at.get(p.at);
          if (el) yield { now, words: now.reader.words(el), part, item: p };
        }
      }
  }

  /** The places of `words` in the paragraphs of `parts`: as they are written, else with plain
   * spaces and quotes, else without the signs of Markdown. */
  #find(parts: readonly Part[], asked: string, edit: number, given = "", whole = false) {
    const all = [...this.#paragraphs(parts)];
    for (const { old, next, look } of waysToAsk(asked, given)) {
      const words = whole ? old.trim() : old;
      const found = all.flatMap((p) => {
        const text = look(p.words.text);
        const at = whole ? (text.trim() === words ? [0] : []) : places(text, words);
        return at.length ? [{ ...p, at, length: words.length, look }] : [];
      });
      if (!found.length) continue;
      if (next === undefined) throw new NotEdited("cannot-change", { edit, what: SIGNS });
      return found.map((f) => ({ ...f, next }));
    }
    return [];
  }

  /** The one paragraph that says `words`. */
  #one(parts: readonly Part[], words: string, edit: number, whole = false) {
    let found = this.#find(parts, words, edit, "", whole);
    // a table of contents says each heading again
    const own = found.filter(({ now, words }) => now.reader.fixedAt(words.paragraph) !== "field");
    if (own.length) found = own;
    const [first] = found;
    if (!first) throw new NotEdited("not-there", { edit });
    if (found.length > 1) throw new NotEdited("several-there", { edit, count: found.length });
    return first;
  }

  #table(
    parts: readonly Part[],
    n: number,
    edit: number,
  ): { table: Table; part: Part; now: Now; el: El } {
    let left = n;
    for (const part of parts)
      for (const item of part.body)
        if (isTable(item) && --left === 0) {
          const now = this.#at(item.part ?? BODY);
          const el = item.at === undefined ? undefined : now.at.get(item.at);
          if (el) return { table: item, part, now, el };
        }
    throw new NotEdited("no-cell", { edit });
  }

  // ---- the changes ---------------------------------------------------------------------------

  async make(edit: DocumentEdit, n: number): Promise<void> {
    this.file.tick();
    if (edit.do === "set-cells" || edit.do === "add-rows" || edit.do === "add-sheet")
      throw new NotEdited("cannot-change", {
        edit: n,
        what: "a document with no sheets; a cell of its tables is set with `set-cell`",
      });
    const parts = this.#sectionsAt(edit.section, n);
    if (edit.do === "replace") this.#replace(parts, edit, n);
    else if (edit.do === "add") await this.#add(parts, edit, n);
    else if (edit.do === "remove") {
      const { now, words, part } = this.#one(parts, edit.paragraph, n, true);
      const taken = this.#removal(now, words.paragraph, n, edit.lose);
      this.#tell(n, part, { before: words.text, lost: heldBy(now.xml, [words.paragraph]) });
      this.#write(now, taken);
    } else if (edit.do === "remove-table") {
      const { now, el, part, table } = this.#table(parts, edit.table, n);
      const taken = this.#removal(now, el, n, edit.lose);
      this.#tell(n, part, { before: tableText(table), lost: heldBy(now.xml, [el]) });
      this.#write(now, taken);
    } else this.#cell(parts, edit, n);
  }

  /** `lost`: what went besides words; empty for nothing. */
  #tell(
    edit: number,
    part: Part,
    { lost, ...change }: Pick<ChangedPlace, "before" | "after" | "lost">,
    where = part.head.title,
  ): void {
    this.places.push({ edit, where, ...change, ...(lost ? { lost } : {}) });
  }

  #replace(
    parts: readonly Part[],
    { old, new: next, all }: Extract<DocumentEdit, { do: "replace" }>,
    edit: number,
  ): void {
    const found = this.#find(parts, old, edit, next).map((f) => ({
      ...f,
      changes: f.at.map((at) =>
        differences(f.words.text.slice(at, at + f.length), f.next, f.look).map((d) => ({
          ...d,
          from: d.from + at,
          to: d.to + at,
        })),
      ),
    }));
    if (!found.length) throw new NotEdited("not-there", { edit });
    // what Word works out it writes again by itself: such a place is none to choose from
    let blocked: Fixed | undefined;
    const open = found.flatMap((f) => {
      const changes = f.changes.filter((c) => {
        try {
          rewrite(f.now.xml, f.words, c);
          return true;
        } catch (e) {
          if (!(e instanceof InTheWay)) throw e;
          blocked ??= e.by;
          return false;
        }
      });
      return changes.length ? [{ ...f, changes }] : [];
    });
    const count = open.reduce((sum, f) => sum + f.changes.length, 0);
    if (!count) throw new InTheWay(blocked ?? "field");
    if (count > 1 && !all) throw new NotEdited("several-there", { edit, count });
    const byPart = new Map<Now, Splice[]>();
    for (const { now, words, part, changes } of open) {
      const mine = changes.flat();
      const splices = rewrite(now.xml, words, mine);
      byPart.set(now, [...(byPart.get(now) ?? []), ...splices]);
      this.#tell(edit, part, { before: words.text, after: spliced(words.text, mine) });
    }
    for (const [now, splices] of byPart) this.#write(now, splices);
  }

  /** What takes `el`, a paragraph or a table, out. */
  #removal(now: Now, el: El, edit: number, lose = false): Splice[] {
    const { xml } = now;
    const fixed = now.reader.fixedAt(el);
    if (fixed) throw new InTheWay(fixed);
    if (cutsField(xml, el)) throw new InTheWay("field");
    const held = heldBy(xml, [el]);
    if (held && !lose) throw new NotEdited("would-lose", { edit, what: held });
    // the marks of what goes on around it stay, and so does the end of a section
    let stays = openMarks(xml, el);
    const section = sectionIn(el);
    const siblings = (el.parent?.kids ?? []).filter((k) =>
      /^w:(p|tbl|sdt|customXml)$/.test(k.name),
    );
    const at = siblings.indexOf(el);
    const [before, after] = [siblings[at - 1], siblings[at + 1]];
    if (section) stays += `<w:p><w:pPr>${source(xml, section)}</w:pPr></w:p>`;
    // a cell ends with a paragraph, nothing that holds paragraphs is empty, and two tables that
    // touch would be one
    else if (
      (el.parent?.name === "w:tc" ? !after && before?.name !== "w:p" : siblings.length === 1) ||
      (before?.name === "w:tbl" && after?.name === "w:tbl")
    ) {
      const properties = kid(el, "w:pPr");
      stays += `<w:p>${properties ? source(xml, properties) : ""}</w:p>`;
    }
    return [{ from: el.at, to: el.end, text: stays }];
  }

  #cell(
    parts: readonly Part[],
    { table: n, row, column, text, lose }: Extract<DocumentEdit, { do: "set-cell" }>,
    edit: number,
  ): void {
    const { table, now, part } = this.#table(parts, n ?? 1, edit);
    const at = table.cells?.[row - 1]?.[column - 1];
    const cell = at === undefined ? undefined : now.at.get(at);
    const merge = cell && kid(kid(cell, "w:tcPr"), "w:vMerge");
    // what is put in a cell merged with the one above it is not shown
    if (!cell || (merge && attr(now.xml, merge, "w:val") !== "restart"))
      throw new NotEdited("no-cell", { edit });
    const blocks = [...cellBlocks(cell)];
    const paragraphs = blocks.filter((b) => b.name === "w:p");
    const first = paragraphs[0];
    if (!first) throw new NotEdited("no-cell", { edit });
    const words = paragraphs.map((p) => now.reader.words(p));
    const lines = text.split("\n");
    const splices: Splice[] = [];
    const gone: El[] = [];
    // a line for each paragraph, those left over taken out
    for (const [i, w] of words.entries()) {
      const line = lines[i];
      if (line === undefined) {
        gone.push(w.paragraph);
        splices.push(...this.#removal(now, w.paragraph, edit, lose));
        continue;
      }
      if (w.pieces.length)
        splices.push(
          ...rewrite(
            now.xml,
            w,
            differences(w.text, line, (text) => text),
          ),
        );
      else if (line) splices.push(...firstWords(now, w.paragraph, line));
    }
    for (const other of blocks) {
      if (other.name === "w:p") continue;
      if (!lose) throw new NotEdited("would-lose", { edit, what: "1 table" });
      splices.push(...this.#removal(now, other, edit, lose));
      gone.push(other);
    }
    const inner = gone.filter((el) => el.name === "w:tbl").length;
    const lost = [inner ? `${inner} table${inner > 1 ? "s" : ""}` : "", heldBy(now.xml, gone)];
    const last = paragraphs.at(-1) as El;
    if (lines.length > paragraphs.length)
      splices.push({
        from: last.end,
        to: last.end,
        text: lines
          .slice(paragraphs.length)
          .map((line) => alike(now.xml, last, line))
          .join(""),
      });
    this.#tell(
      edit,
      part,
      {
        before: words.map((w) => w.text).join("\n"),
        after: text,
        lost: lost.filter(Boolean).join(", "),
      },
      `${part.head.title}: row ${row}, column ${column}${n && n > 1 ? `, table ${n}` : ""}`,
    );
    this.#write(now, splices);
  }

  async #add(
    parts: readonly Part[],
    { markdown, after, before, section }: Extract<DocumentEdit, { do: "add" }>,
    edit: number,
  ): Promise<void> {
    if (after !== undefined && before !== undefined) throw new NotEdited("one-place", { edit });
    const words = after ?? before;
    const blocks = blocksOf(markdown);
    const beside = words === undefined ? undefined : this.#one(parts, words, edit);
    // the notes are at the end of what is read, and in no place of their own
    const texts = parts.filter(
      ({ body }) => !body.some((item) => item.part) && body.some((i) => i.at !== undefined),
    );
    const part = beside?.part ?? texts.at(-1);
    if (beside && beside.now.part !== BODY)
      throw new NotEdited("cannot-change", {
        edit,
        what: "the notes, where only words can be replaced",
      });
    if (!part && section !== undefined)
      throw new NotEdited("cannot-change", {
        edit,
        what: "the notes, where only words can be replaced",
      });
    const now = this.#at(BODY);
    const last = part?.body.at(-1);
    const anchor =
      beside?.words.paragraph ?? (last?.at === undefined ? undefined : now.at.get(last.at));
    // beside words it is in the same content control; at the end of a section it is out of it
    const block = anchor && blockOf(anchor, !beside);
    if (anchor && !block)
      throw new NotEdited("cannot-change", { edit, what: "text in no paragraph of the document" });
    const item = beside?.item ?? (last && !isTable(last) ? last : undefined);
    await this.#put(now, blocks, {
      block,
      before: before !== undefined,
      parts: part ? [part] : [],
      item: item && anchor && !inTable(anchor) ? { item, el: anchor } : undefined,
    });
    this.#tell(
      edit,
      part ?? { head: { key: "", title: this.#name, level: 0, place: {} }, body: [] },
      { after: markdown.trim() },
    );
  }

  /** Fills a document that has nothing in it. */
  async fill(blocks: readonly ContentBlock[]): Promise<void> {
    await this.#put(this.#at(BODY), blocks, {
      before: false,
      parts: [],
      anchors: anchorsOf(blocks),
    });
  }

  /** Puts `blocks` beside `block`, or at the end of the text. */
  async #put(
    now: Now,
    blocks: readonly ContentBlock[],
    to: {
      block?: El | undefined;
      before: boolean;
      parts: readonly Part[];
      item?: { item: Paragraph; el: El } | undefined;
      anchors?: Map<string, string>;
    },
  ): Promise<void> {
    const { xml, root } = now;
    const { block } = to;
    const body = kid(root, "w:body");
    if (!body) throw new Unreadable("damaged");
    const fixed = block && now.reader.fixedAt(block);
    if (fixed) throw new InTheWay(fixed);
    const end = kid(body, "w:sectPr")?.at ?? body.close;
    const at = block ? (to.before ? block.at : block.end) : end;
    if (now.reader.fields.spans.some(({ from, to }) => from < at && at < to))
      throw new InTheWay("field");
    this.#styles ??= new Styles(this.file);
    this.#lists ??= new Lists(this.file);
    const found = stylesOf({ archive: this.file.archive, budget: new Budget(), name: "" });
    const list = to.item && listOn(now, to.item, found);
    const writing: Writing = {
      file: this.file,
      styles: this.#styles,
      lists: this.#lists,
      text: this.#look(now, to.parts) ?? this.#look(now, this.#parts) ?? { paragraph: "", run: "" },
      heading: (level) => this.#headingLook(now, level),
      ...(list ? { list } : {}),
      width: textWidth(now),
      ...this.#tableStyle(now),
      picture: this.#picture,
      left: this.left,
      anchors: to.anchors,
    };
    const made = await written(blocks, writing);
    if (!made.length) return;
    const siblings = block?.parent?.kids.filter((k) => /^w:(p|tbl|sdt)$/.test(k.name)) ?? [];
    const place = block ? siblings.indexOf(block) : -1;
    const [previous, next] = to.before
      ? [siblings[place - 1], block]
      : [block, block ? siblings[place + 1] : undefined];
    // two tables that touch would be one, and a table needs a paragraph after it
    const empty = "<w:p/>";
    const isTbl = (part: string | undefined) => part?.startsWith("<w:tbl>");
    const all = made.flatMap((part, i) =>
      isTbl(part) && isTbl(made[i + 1]) ? [part, empty] : [part],
    );
    if (previous?.name === "w:tbl" && isTbl(all[0])) all.unshift(empty);
    if (isTbl(all.at(-1)) && next?.name !== "w:p") all.push(empty);
    const splices: Splice[] = [];
    // what is added after the last paragraph of a section is in it
    const section = block && !to.before && block.name === "w:p" ? sectionIn(block) : undefined;
    if (section) {
      splices.push({ from: section.at, to: section.end, text: "" });
      all.push(`<w:p><w:pPr>${source(xml, section)}</w:pPr></w:p>`);
    }
    splices.push({ from: at, to: at, text: all.join("") });
    this.#write(now, splices);
  }

  // ---- how it looks --------------------------------------------------------------------------

  /** How most of the text of `parts` looks, its headings, lists, tables and quotes aside. */
  #look(now: Now, parts: readonly Part[]): Look | undefined {
    const looks = new Map<string, { look: Look; letters: number }>();
    for (const { body } of parts)
      for (const item of body) {
        if (isTable(item) || item.heading || item.list || item.part || item.at === undefined)
          continue;
        const el = now.at.get(item.at);
        if (el?.parent?.name !== "w:body") continue;
        const look = lookOf(now, el, TEXT_LOOK);
        const key = look.paragraph + look.run;
        const letters = item.spans.reduce((sum, { text }) => sum + text.length, 0);
        const known = looks.get(key);
        if (known) known.letters += letters;
        else looks.set(key, { look, letters });
      }
    return [...looks.values()].sort((a, b) => b.letters - a.letters)[0]?.look;
  }

  /** How the document's own headings of a level look. */
  #headingLook(now: Now, level: number): Look | undefined {
    for (const { body } of this.#parts)
      for (const item of body) {
        if (isTable(item) || item.heading !== level || item.part || item.at === undefined) continue;
        const el = now.at.get(item.at);
        // the document's title is a heading of the first level too, and none that others are like
        if (
          el &&
          /^<w:pStyle /.test(lookOf(now, el, HEADING_LOOK).paragraph) &&
          !titled(now, el, this.file)
        )
          return lookOf(now, el, HEADING_LOOK);
      }
    return undefined;
  }

  #tableStyle(now: Now): { table?: string } {
    for (const el of within(now.root)) {
      if (el.name !== "w:tbl") continue;
      const style = kid(kid(el, "w:tblPr"), "w:tblStyle");
      const id = style && attr(now.xml, style, "w:val");
      if (id) return { table: id };
    }
    return {};
  }
}

/** The properties a new paragraph takes from one it is to look like. */
const TEXT_LOOK = {
  p: /^w:(pStyle|widowControl|suppressAutoHyphens|bidi|spacing|ind|contextualSpacing|jc|textAlignment)$/,
  r: /^w:(rFonts|color|sz|szCs|rtl|cs|lang)$/,
};
const HEADING_LOOK = {
  p: /^w:(pStyle|keepNext|keepLines|widowControl|numPr|bidi|spacing|ind|jc|outlineLvl)$/,
  r: /^w:(rFonts|b|bCs|i|iCs|caps|smallCaps|color|sz|szCs|u|rtl|cs|lang)$/,
};
const LIST_LOOK = { p: new RegExp(`${TEXT_LOOK.p.source}|^w:tabs$`), r: TEXT_LOOK.r };

function lookOf({ xml }: Now, el: El, { p, r }: { p: RegExp; r: RegExp }): Look {
  const some = (properties: El | undefined, which: RegExp) =>
    (properties?.kids ?? [])
      .filter((k) => which.test(k.name))
      .map((k) => source(xml, k))
      .join("");
  // the run that says the most
  let most: El | undefined;
  let letters = 0;
  for (const k of within(el, (k) => k.name === "w:p")) {
    if (k.name !== "w:r") continue;
    const n = k.kids.reduce((sum, t) => (t.name === "w:t" ? sum + t.close - t.inner : sum), 0);
    if (n > letters) [most, letters] = [k, n];
  }
  return { paragraph: some(kid(el, "w:pPr"), p), run: some(most && kid(most, "w:rPr"), r) };
}

/** Whether a paragraph has the style of the document's title. */
function titled({ xml }: Now, el: El, file: WordFile): boolean {
  const style = kid(kid(el, "w:pPr"), "w:pStyle");
  const id = style && attr(xml, style, "w:val");
  return !!id && new Styles(file).known("Title") === id;
}

/** The list an item is in, for one that follows it. */
function listOn(
  now: Now,
  { item, el }: { item: Paragraph; el: El },
  styles: Map<string, Style>,
): ListOn | undefined {
  if (!item.list) return undefined;
  const properties = kid(el, "w:pPr");
  const [style, own] = [kid(properties, "w:pStyle"), kid(kid(properties, "w:numPr"), "w:numId")];
  const num = own
    ? attr(now.xml, own, "w:val")
    : style && styles.get(attr(now.xml, style, "w:val") ?? "")?.list;
  if (!num || !/^\d{1,9}$/.test(num)) return undefined;
  return {
    num,
    level: (item.level ?? 1) - 1,
    ordered: item.list === "number",
    look: lookOf(now, el, LIST_LOOK),
  };
}

/** The width of the text on the page, in twentieths of a point. */
function textWidth({ xml, root }: Now): number {
  const section = kid(kid(root, "w:body"), "w:sectPr");
  const [size, margins] = [kid(section, "w:pgSz"), kid(section, "w:pgMar")];
  const n = (el: El | undefined, name: string) => Number((el && attr(xml, el, name)) ?? Number.NaN);
  const width = n(size, "w:w") - n(margins, "w:left") - n(margins, "w:right");
  return width >= 1000 && width <= 40_000 ? Math.floor(width) : 9026;
}

const inTable = (el: El) => [...above(el)].some(({ name }) => name === "w:tbl");

/** The block of the document `el` is in, a table when it is in one: a paragraph of the text, or
 * of a content control in it unless `out`. */
function blockOf(el: El, out: boolean): El | undefined {
  const chain = [el, ...above(el)];
  const body = chain.findIndex(({ name }) => name === "w:body");
  if (body < 1) return undefined;
  if (out) return chain[body - 1];
  let at = body - 1;
  while (at > 0 && /^w:(sdt|sdtContent|customXml)$/.test(chain[at]?.name ?? "")) at--;
  return chain[at];
}

/** The paragraphs and tables of a cell, those in its content controls included. */
function* cellBlocks(el: El): Generator<El> {
  for (const k of el.kids)
    if (/^w:(p|tbl)$/.test(k.name)) yield k;
    else if (/^w:(sdt|sdtContent|customXml)$/.test(k.name)) yield* cellBlocks(k);
}

/** The look of a paragraph's end is that of the words first typed in it. */
function markLook({ xml }: { xml: string }, paragraph: El): string {
  const mark = kid(kid(paragraph, "w:pPr"), "w:rPr");
  const inner = (mark?.kids ?? [])
    .filter(({ name }) => !/^w:(ins|del|moveFrom|moveTo|rPrChange)$/.test(name))
    .map((k) => source(xml, k))
    .join("");
  return inner && `<w:rPr>${inner}</w:rPr>`;
}

/** Words put in a paragraph that has none. */
function firstWords(now: Now, paragraph: El, text: string): Splice[] {
  const { xml, reader } = now;
  const fixed = reader.fixedAt(paragraph);
  if (fixed) throw new InTheWay(fixed);
  const run = `<w:r>${markLook(now, paragraph)}${runText(text)}</w:r>`;
  // an empty element (`<w:p/>`) gets an end
  if (paragraph.inner === paragraph.end)
    return [
      {
        from: paragraph.at,
        to: paragraph.end,
        text: `<${tagOf(xml, paragraph).replace(/\/$/, "").trimEnd()}>${run}</w:p>`,
      },
    ];
  return [{ from: paragraph.close, to: paragraph.close, text: run }];
}

/** A paragraph as `like` is, that says `text`. */
function alike(xml: string, like: El, text: string): string {
  const properties = kid(like, "w:pPr");
  const kept = (properties?.kids ?? [])
    .filter(({ name }) => !/^w:(sectPr|pPrChange)$/.test(name))
    .map((k) => source(xml, k))
    .join("");
  const run = [...within(like, (k) => k.name === "w:p")].find((k) => k.name === "w:r");
  const look = run ? kid(run, "w:rPr") : undefined;
  return `<w:p>${kept && `<w:pPr>${kept}</w:pPr>`}<w:r>${look ? source(xml, look) : markLook({ xml }, like)}${runText(text)}</w:r></w:p>`;
}

const tableText = ({ rows }: Table) =>
  rows
    .map((row) =>
      row.map((cell) => cell.map((p) => p.spans.map((s) => s.text).join("")).join(" ")).join(" | "),
    )
    .join("\n");
