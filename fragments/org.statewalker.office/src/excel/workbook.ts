// An Excel workbook being changed, and read for one who changes it: its sheets' cells by their
// names, with formulas as formulas. New values are held apart until all are known; then each is
// written in its cell's place in the sheet's text, so that all else stays as it is.

import { attribute, decode, tagsOf, targets } from "@statewalker/fragment.compare/xml";
import { NotEdited, Unreadable } from "@statewalker/system.files/content";
import { type CellStyle, cellStyles, sharedStrings, shown } from "../content/excel.js";
import { widthOf } from "../make/text.js";
import { archiveOf, HEAD, OFFICE, OfficeFile } from "../parts.js";
import {
  attr,
  type El,
  escaped,
  kid,
  type Splice,
  source,
  spliced,
  tagOf,
  treeOf,
} from "../word/tree.js";
import {
  type Area,
  areaName,
  areaOf,
  contains,
  MAX_COLUMN,
  MAX_READ,
  MAX_ROW,
  nameOf,
  oneCell,
  readFormula,
  shifted,
  spoken,
  stored,
  unwritable,
} from "./formula.js";

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const BOOK = "xl/workbook.xml";
const SHEET_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml";
/** The most letters of a cell, and of a formula: Excel's own limits. */
const MAX_CELL = 32_767;
const MAX_FORMULA = 8192;
/** How often the formulas are gone through for those that depend on one found to: a chain longer
 * than that, written from its end, makes all of them count. */
const MAX_ROUNDS = 64;

export type CellValue = string | number | boolean;

/** What a cell is given: a formula, or a value as the file has it. */
interface NewCell {
  formula?: string;
  type?: "b" | "inlineStr";
  value?: string;
  style: number | undefined;
}
interface Row {
  el: El;
  cells: Map<number, El>;
}
interface Table {
  area: Area;
  heads: number;
  totals: number;
  name: string;
  part: string;
}

/** Stands for a formula that is not understood, so its cells are not known. */
const UNREAD = "…";

const cannot = (edit: number, what: string) => new NotEdited("cannot-change", { edit, what });

export class Sheet {
  readonly name: string;
  readonly part: string;
  readonly #file: OfficeFile;
  /** What the names of its elements begin with: "" or "x:". */
  prefix = "";
  xml = "";
  root: El | undefined;
  data: El | undefined;
  readonly rows = new Map<number, Row>();
  /** The new cells, by row and column. */
  readonly made = new Map<number, Map<number, NewCell>>();
  readonly merged: Area[] = [];
  /** The formulas whose results fill more than their own cell. */
  readonly arrays: Area[] = [];
  #tables: Table[] | undefined;

  constructor(name: string, part: string, file: OfficeFile) {
    this.name = name;
    this.part = part;
    this.#file = file;
    this.#read(file.text(part));
  }

  #read(xml: string): void {
    this.xml = xml;
    const root = treeOf(xml, this.#file.tick);
    this.root = root;
    this.prefix = root.name.slice(0, root.name.indexOf(":") + 1);
    const p = this.prefix;
    this.data = kid(root, `${p}sheetData`);
    this.rows.clear();
    // cells that do not say where they are follow the one before: they are made to say it
    const missing: Splice[] = [];
    const say = (el: El, name: string) => {
      const at = el.at + 1 + el.name.length;
      missing.push({ from: at, to: at, text: ` r="${name}"` });
    };
    let row = 0;
    for (const r of this.data?.kids ?? []) {
      if (r.name !== `${p}row`) continue;
      asWritten(xml, r);
      const named = Number(attr(xml, r, "r"));
      row = named || row + 1;
      if (!(row <= MAX_ROW)) throw new Unreadable("damaged");
      if (!named) say(r, String(row));
      const cells = new Map<number, El>();
      let column = -1;
      for (const c of r.kids) {
        if (c.name !== `${p}c`) continue;
        asWritten(xml, c);
        const name = attr(xml, c, "r");
        const area = areaOf(name ?? "");
        // one outside of what a sheet holds
        if (name && !area) throw new Unreadable("damaged");
        column = area?.column ?? column + 1;
        if (column > MAX_COLUMN) throw new Unreadable("damaged");
        if (!area) say(c, nameOf(row, column));
        cells.set(column, c);
        const f = kid(c, `${p}f`);
        if (f) asWritten(xml, f);
        const ref = f && attr(xml, f, "t") !== "shared" && areaOf(attr(xml, f, "ref") ?? "");
        if (ref && !oneCell(ref)) this.arrays.push(ref);
      }
      this.rows.set(row, { el: r, cells });
    }
    // what else of the sheet is looked at
    for (const name of ["sheetProtection", "cols", "mergeCells", "dimension"]) {
      const el = kid(root, `${p}${name}`);
      for (const one of el ? [el, ...el.kids] : []) asWritten(xml, one);
    }
    if (missing.length) {
      this.arrays.length = 0;
      this.#read(spliced(xml, missing));
      return;
    }
    for (const { name, at, inner } of kid(root, `${p}mergeCells`)?.kids ?? []) {
      const area = name === `${p}mergeCell` && areaOf(attribute(xml.slice(at, inner), "ref") ?? "");
      if (area) this.merged.push(area);
    }
  }

  /** Its text with more in it, before any of its cells is named. */
  rewrite(xml: string): void {
    this.#read(xml);
  }

  get locked(): boolean {
    const el = this.root && kid(this.root, `${this.prefix}sheetProtection`);
    return !!el && /^(1|true)$/.test(attr(this.xml, el, "sheet") ?? "");
  }

  cell(row: number, column: number): El | undefined {
    return this.rows.get(row)?.cells.get(column);
  }

  /** The tables people made of its cells ("Format as Table"). */
  get tables(): Table[] {
    if (this.#tables) return this.#tables;
    this.#tables = [];
    for (const part of targets(this.#file.archive, this.part).values()) {
      if (!/\/tables\//.test(part)) continue;
      for (const { local, tag, opens } of tagsOf(this.#file.archive, part)) {
        if (local !== "table" || !opens) continue;
        const area = areaOf(attribute(tag, "ref") ?? "");
        if (area)
          this.#tables.push({
            area,
            heads: Number(attribute(tag, "headerRowCount") ?? 1),
            totals: Number(attribute(tag, "totalsRowCount") ?? 0),
            name: attribute(tag, "displayName") ?? attribute(tag, "name") ?? "",
            part,
          });
        break;
      }
    }
    return this.#tables;
  }

  /** Whether a cell of the file, or a new one, holds something. */
  holds(row: number, column: number): boolean {
    const made = this.made.get(row)?.get(column);
    if (made) return made.formula !== undefined || made.value !== undefined;
    return !!this.cell(row, column)?.kids.length;
  }
  /** The columns of `row` that hold something, in order. */
  filled(row: number): number[] {
    const all = new Set([
      ...(this.rows.get(row)?.cells.keys() ?? []),
      ...(this.made.get(row)?.keys() ?? []),
    ]);
    return [...all].filter((c) => this.holds(row, c)).sort((a, b) => a - b);
  }
  /** Its rows that hold something, in order. */
  filledRows(): number[] {
    const all = new Set([...this.rows.keys(), ...this.made.keys()]);
    return [...all].filter((row) => this.filled(row).length).sort((a, b) => a - b);
  }

  put(row: number, column: number, cell: NewCell): void {
    const cells = this.made.get(row) ?? new Map<number, NewCell>();
    this.made.set(row, cells.set(column, cell));
  }
}

/** Refuses an element whose attributes are not in double quotes: XML too, which no
 * Office program writes, and which would be taken for one without attributes. */
function asWritten(xml: string, el: El): void {
  if (/'|\s=|=\s/.test(tagOf(xml, el))) throw new Unreadable("damaged");
}

interface Written {
  sheet: Sheet;
  row: number;
  column: number;
  el: El;
  /** The cells it takes; undefined when they cannot be known. */
  takes: { sheet: Sheet; area: Area }[] | undefined;
  /** The cells its results are in. */
  fills: Area | undefined;
}

export class Workbook {
  readonly file: OfficeFile;
  readonly sheets: Sheet[] = [];
  #strings: string[] | undefined;
  #styles: CellStyle[];
  readonly #restyled = new Map<string, number>();
  readonly #from1904: boolean;
  /** The names given to cells, in small letters, and what they stand for. */
  readonly #names = new Map<string, string>();

  constructor(bytes: Uint8Array) {
    this.file = new OfficeFile(archiveOf(bytes, BOOK), BOOK);
    const { archive } = this.file;
    const paths = targets(archive, BOOK);
    let from1904 = false;
    for (const { local, opens, tag, words } of tagsOf(archive, BOOK)) {
      if (!opens) continue;
      if (local === "workbookPr") from1904 = /^(1|true)$/.test(attribute(tag, "date1904") ?? "");
      else if (local === "definedName") {
        const name = (attribute(tag, "name") ?? "").toLowerCase();
        // one that each sheet has its own of says nothing certain
        this.#names.set(name, this.#names.has(name) ? "" : decode(words));
      } else if (local === "sheet") {
        const part = paths.get(attribute(tag, "r:id") ?? "") ?? "";
        // a sheet that is one chart has no cells
        if (!this.file.has(part)) throw new Unreadable("damaged");
        this.sheets.push(new Sheet(attribute(tag, "name") ?? "", part, this.file));
      }
    }
    this.#from1904 = from1904;
    this.#styles = cellStyles(archive);
  }

  sheet(name: string | undefined): Sheet | undefined {
    if (name === undefined) return this.sheets.find(({ data }) => data);
    const wanted = name.toLowerCase();
    return this.sheets.find((s) => s.data && s.name.toLowerCase() === wanted);
  }

  // ---- reading ---------------------------------------------------------------------------------

  /** A cell's formula, as a person writes it; undefined for none. */
  #formula(sheet: Sheet, row: number, column: number): string | undefined {
    const el = sheet.cell(row, column);
    const f = el && kid(el, `${sheet.prefix}f`);
    if (!f) return undefined;
    const own = decode(sheet.xml.slice(f.inner, f.close));
    if (own) return own;
    const master = this.#master(sheet, f);
    if (master && master.text.length > MAX_READ) throw new Unreadable("damaged");
    this.file.tick();
    if (!master) return undefined;
    return shifted(master.text, row - master.row, column - master.column) ?? UNREAD;
  }

  readonly #masters = new Map<Sheet, Map<string, { text: string; row: number; column: number }>>();
  /** The formula that `f`, one of several cells' alike, repeats. */
  #master(sheet: Sheet, f: El) {
    let known = this.#masters.get(sheet);
    if (!known) {
      known = new Map();
      this.#masters.set(sheet, known);
      for (const [row, { cells }] of sheet.rows)
        for (const [column, el] of cells) {
          const f = kid(el, `${sheet.prefix}f`);
          if (!f || attr(sheet.xml, f, "t") !== "shared") continue;
          const text = decode(sheet.xml.slice(f.inner, f.close));
          if (text) known.set(attr(sheet.xml, f, "si") ?? "", { text, row, column });
        }
    }
    return known.get(attr(sheet.xml, f, "si") ?? "");
  }

  /** What a cell shows, and its formula; empty for an empty cell. */
  read(sheet: Sheet, row: number, column: number): { text: string; formula?: string } {
    const made = sheet.made.get(row)?.get(column);
    if (made) {
      if (made.formula !== undefined) return { text: "", formula: `=${made.formula}` };
      return { text: this.#shown(made.type, made.value ?? "", made.style) };
    }
    const el = sheet.cell(row, column);
    if (!el) return { text: "" };
    const { xml, prefix } = sheet;
    const v = kid(el, `${prefix}v`);
    const inline = kid(el, `${prefix}is`);
    const type = attr(xml, el, "t");
    const value = v
      ? decode(xml.slice(v.inner, v.close))
      : inline
        ? this.#inline(sheet, inline)
        : "";
    const formula = this.#formula(sheet, row, column);
    return {
      text: this.#shown(type, value, Number(attr(xml, el, "s") ?? 0)),
      ...(formula === undefined ? {} : { formula: `=${spoken(formula)}` }),
    };
  }

  #inline({ xml, prefix }: Sheet, el: El): string {
    return el.kids
      .flatMap((k) => (k.name === `${prefix}r` ? k.kids : [k]))
      .filter((k) => k.name === `${prefix}t`)
      .map((t) => decode(xml.slice(t.inner, t.close)))
      .join("");
  }

  #shown(type: string | undefined, value: string, style: number | undefined): string {
    if (type === "s") {
      this.#strings ??= sharedStrings({ archive: this.file.archive });
      return (value && this.#strings[Number(value)]) || "";
    }
    if (type === "b") return value === "1" ? "TRUE" : value && "FALSE";
    if (type && type !== "n") return value;
    return shown(value, this.#styles[style ?? 0]?.format, this.#from1904);
  }

  // ---- changing --------------------------------------------------------------------------------

  /** The style a new cell takes: its row's, else its column's. */
  #styleFor(sheet: Sheet, row: number, column: number): number | undefined {
    const { xml, root, prefix } = sheet;
    const line = sheet.rows.get(row)?.el;
    if (line && /^(1|true)$/.test(attr(xml, line, "customFormat") ?? ""))
      return Number(attr(xml, line, "s") ?? 0);
    const columns = (root && kid(root, `${prefix}cols`)?.kids) ?? [];
    // each names one column at least
    if (columns.length > MAX_COLUMN + 1) throw new Unreadable("damaged");
    for (const col of columns) {
      const [min, max] = [Number(attr(xml, col, "min")), Number(attr(xml, col, "max"))];
      if (column + 1 >= min && column + 1 <= max) {
        const style = attr(xml, col, "style");
        return style === undefined ? undefined : Number(style);
      }
    }
    return undefined;
  }

  styleOf(sheet: Sheet, row: number, column: number): number | undefined {
    const made = sheet.made.get(row)?.get(column);
    if (made) return made.style;
    const el = sheet.cell(row, column);
    if (!el) return this.#styleFor(sheet, row, column);
    const style = attr(sheet.xml, el, "s");
    return style === undefined ? undefined : Number(style);
  }

  /** The style `from` with another way to show numbers (one of Excel's own). */
  #restyle(from: number | undefined, format: number): number | undefined {
    const key = `${from ?? 0} ${format}`;
    const known = this.#restyled.get(key);
    if (known !== undefined) return known;
    const part = "xl/styles.xml";
    const xml = this.file.text(part);
    if (!xml) return undefined;
    const root = treeOf(xml, this.file.tick);
    const all = root.kids.find((k) => /(^|:)cellXfs$/.test(k.name));
    const like = all?.kids[from ?? 0];
    if (!all || !like) return undefined;
    const old = source(xml, like);
    const head = tagOf(xml, like).replace(
      /\s(numFmtId|applyNumberFormat|quotePrefix)="[^"]*"/g,
      "",
    );
    const bare = head.slice(like.name.length);
    const made = `<${like.name} numFmtId="${format}" applyNumberFormat="1"${bare}>${old.slice(like.inner - like.at)}`;
    const count = all.kids.length;
    const tag = xml.slice(all.at, all.inner).replace(/\scount="[^"]*"/, ` count="${count + 1}"`);
    this.file.write(
      part,
      spliced(xml, [
        { from: all.at, to: all.inner, text: tag },
        { from: all.close, to: all.close, text: made },
      ]),
    );
    this.#styles = cellStyles(this.file.archive);
    this.#restyled.set(key, count);
    return count;
  }

  /** What a file has for `value` in a cell of this style; `number`: it held one before. */
  #cellOf(value: CellValue, style: number | undefined, number: boolean, edit: number): NewCell {
    if (typeof value === "boolean") return { type: "b", value: value ? "1" : "0", style };
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw cannot(edit, "a number that is none");
      return { value: String(value), style };
    }
    if (value === "") return { style };
    const now = this.#styles[style ?? 0] ?? { format: undefined, text: false, plain: true };
    if (/^=./s.test(value)) {
      const formula = this.#checked(value.slice(1).trim(), edit);
      // in a cell for text Excel would show the formula itself
      return { formula, style: now.text ? (this.#restyle(style, 0) ?? style) : style };
    }
    const text = value.replace(/^'(?==)/, "");
    if (text.length > MAX_CELL) throw cannot(edit, `a text of more than ${MAX_CELL} letters`);
    const as = text === value && !now.text ? this.#number(text, now, number) : undefined;
    if (as) {
      const into = as.format === undefined ? style : this.#restyle(style, as.format);
      if (as.format === undefined || into !== undefined) return { value: as.value, style: into };
    }
    return { type: "inlineStr", value: text, style };
  }

  /** A text that is a number to such a cell, and the format that shows it where the cell has none. */
  #number(text: string, { format, plain }: CellStyle, number: boolean) {
    const [, day, time] = /^(\d{4}-\d\d-\d\d)(?:[ T](\d\d:\d\d(?::\d\d)?))?$/.exec(text) ?? [];
    if (day && (plain || format === "date" || format === "date-time")) {
      const at = Date.parse(`${day}T${time ?? "00:00"}Z`);
      // Excel counts from 1900, with a day too many in its first two months
      if (Number.isNaN(at) || at < Date.UTC(1900, 2, 1)) return undefined;
      if (new Date(at).toISOString().slice(0, 10) !== day) return undefined;
      const serial = at / 86_400_000 + 25_569 - (this.#from1904 ? 1462 : 0);
      if (serial < 0) return undefined;
      return {
        value: String(Number(serial.toPrecision(15))),
        ...(plain ? { format: time ? 22 : 14 } : {}),
      };
    }
    const share = /^(-?\d{1,13}(?:\.(\d{1,10}))?)%$/.exec(text);
    if (share && (plain || format === "percent"))
      return {
        value: String(Number((Number(share[1]) / 100).toPrecision(15))),
        ...(plain ? { format: share[2] ? 10 : 9 } : {}),
      };
    const [, hours, minutes, seconds = "0"] =
      /^(\d{1,4}):([0-5]\d)(?::([0-5]\d))?$/.exec(text) ?? [];
    if (hours && (format === "time" || format === "elapsed")) {
      const all = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
      return { value: String(Number((all / 86_400).toPrecision(15))) };
    }
    if (/^-?(0|[1-9]\d{0,14})(\.\d{1,14})?$/.test(text) && (number || (!plain && !format)))
      return { value: String(Number(text)) };
    return undefined;
  }

  /** A new formula as the file has it: one that Excel would call the file damaged for is refused. */
  #checked(text: string, edit: number): string {
    const formula = readFormula(text);
    const no = (why: string) => cannot(edit, `the formula "=${text.slice(0, 200)}": ${why}`);
    if (text.length > MAX_FORMULA) throw no(`more than ${MAX_FORMULA} letters`);
    const wrong = formula.wrong ?? formula.misfit;
    if (wrong) throw no(wrong);
    const not = unwritable(formula);
    if (not) throw cannot(edit, not);
    for (const { sheet } of formula.cells)
      if (sheet !== undefined && !this.#named(sheet)) throw no(`no sheet "${sheet}"`);
    for (const name of formula.tables) if (!this.#table(name)) throw no(`no table "${name}"`);
    return stored(text, formula);
  }
  #named = (name: string) => this.sheets.find((s) => s.name.toLowerCase() === name.toLowerCase());
  #table(name: string): { sheet: Sheet; table: Table } | undefined {
    for (const sheet of this.sheets)
      for (const table of sheet.tables)
        if (table.name.toLowerCase() === name.toLowerCase()) return { sheet, table };
    return undefined;
  }

  /** Sets one cell. `style` for one that is not there yet; without, it takes its row's or its
   * column's. */
  set(
    sheet: Sheet,
    row: number,
    column: number,
    value: CellValue,
    edit: number,
    style?: number,
  ): void {
    this.file.tick();
    if (row > MAX_ROW || column > MAX_COLUMN) throw new NotEdited("no-cell", { edit });
    if (sheet.locked) throw cannot(edit, `the protected sheet "${sheet.name}"`);
    const name = nameOf(row, column);
    if (
      sheet.merged.some((a) => contains(a, row, column) && (a.row !== row || a.column !== column))
    )
      throw new NotEdited("no-cell", { edit });
    const array = sheet.arrays.find((a) => contains(a, row, column));
    if (array)
      throw cannot(edit, `${name}, filled with others by one formula (${areaName(array)})`);
    for (const { area, heads, name: table } of sheet.tables)
      if (heads && row === area.row && contains(area, row, column)) {
        if (String(value) === this.read(sheet, row, column).text) return;
        throw cannot(edit, `${name}, the name of a column of the table "${table}"`);
      }
    const el = sheet.cell(row, column);
    const v = el && kid(el, `${sheet.prefix}v`);
    const number = !!v && /^n?$/.test(attr(sheet.xml, el, "t") ?? "");
    const there = el || sheet.made.get(row)?.has(column);
    const own = (there ? undefined : style) ?? this.styleOf(sheet, row, column);
    sheet.put(row, column, this.#cellOf(value, own, number, edit));
  }

  /** Where rows added to a sheet begin, and the row whose look they take. */
  end(sheet: Sheet, edit: number): { row: number; column: number; like?: number; table?: Table } {
    const rows = sheet.filledRows();
    const last = rows.at(-1);
    if (last === undefined) return { row: 1, column: 0 };
    const table = sheet.tables.find(({ area }) => area.lastRow === last);
    const totals = `a sheet that ends with its totals (row ${last}): set the cells of row ${last} and ${last + 1} instead, the totals last, with formulas that take the new row in`;
    if (table?.totals) throw cannot(edit, totals);
    // a formula there over the cells right above it
    for (const column of sheet.filled(last)) {
      const { formula } = this.read(sheet, last, column);
      const over = ({ area, sheet: other }: { area: Area; sheet?: string }) =>
        !other && !oneCell(area) && contains(area, last - 1, column) && area.lastRow === last - 1;
      if (formula && !table && readFormula(formula.slice(1)).cells.some(over))
        throw cannot(edit, totals);
    }
    const first = rows.reduce(
      (least, row) => Math.min(least, sheet.filled(row)[0] as number),
      MAX_COLUMN,
    );
    return {
      row: last + 1,
      column: table?.area.column ?? first,
      // the first row names the columns
      ...(rows.length > 1 && !(table && table.area.row === last) ? { like: last } : {}),
      ...(table ? { table } : {}),
    };
  }

  /** The tables that got more rows, by their parts. */
  readonly #longer = new Map<string, number>();
  extend({ part, area }: Table, lastRow: number): void {
    area.lastRow = lastRow;
    this.#longer.set(part, lastRow);
  }

  addSheet(name: string, edit: number): Sheet {
    const clean = name.trim();
    if (
      !clean ||
      clean !== name ||
      /[\p{Cc}[\]:*?/\\]/u.test(name) ||
      /^'|'$|^history$/i.test(name)
    )
      throw cannot(edit, `"${name}", which Excel takes for no sheet's name`);
    if (this.#named(name)) throw cannot(edit, `"${name}", which is there already`);
    const book = this.file.text(BOOK);
    if (/<(\w+:)?workbookProtection\s[^<>]*lockStructure="(1|true)"/.test(book))
      throw cannot(edit, "a workbook whose sheets are protected");
    const sheets = /<\/((?:\w+:)?)sheets>/.exec(book);
    if (!sheets || book.includes("http://purl.oclc.org/ooxml/"))
      throw cannot(edit, "a workbook of the strict format, to which no sheet is added");
    let n = 1;
    while (this.file.has(`xl/worksheets/sheet${n}.xml`)) n++;
    const part = `xl/worksheets/sheet${n}.xml`;
    this.file.write(part, `${HEAD}<worksheet xmlns="${MAIN}"><sheetData></sheetData></worksheet>`);
    this.file.declare(part, SHEET_TYPE);
    const id = this.file.relate("worksheet", `worksheets/sheet${n}.xml`);
    const used = [...book.matchAll(/\ssheetId="(\d+)"/g)].map(([, of]) => Number(of));
    this.file.write(
      BOOK,
      `${book.slice(0, sheets.index)}<${sheets[1]}sheet xmlns:r="${OFFICE}" name="${escaped(name)}" sheetId="${Math.max(0, ...used) + 1}" r:id="${id}"/>${book.slice(sheets.index)}`,
    );
    const sheet = new Sheet(name, part, this.file);
    this.sheets.push(sheet);
    return sheet;
  }

  // ---- what depends on what changed ------------------------------------------------------------

  /** The cells a formula takes; undefined when they cannot be known. */
  #takes(sheet: Sheet, text: string, deep = 0): Written["takes"] {
    const formula = readFormula(text);
    if (formula.vague || deep > 8) return undefined;
    const all: NonNullable<Written["takes"]> = [];
    for (const { sheet: name, area } of formula.cells) {
      const on = name === undefined ? sheet : this.#named(name);
      if (!on) return undefined;
      all.push({ sheet: on, area });
    }
    for (const name of formula.tables) {
      const found = this.#table(name);
      if (!found) return undefined;
      all.push({ sheet: found.sheet, area: found.table.area });
    }
    for (const name of formula.names) {
      const means = this.#names.get(name.toLowerCase());
      // cells named without $ are others for each formula
      const fixed =
        means !== undefined &&
        readFormula(means).cells.every(({ from, to }) =>
          /^(\$[A-Z]+\$\d+(:\$[A-Z]+\$\d+)?|\$[A-Z]+:\$[A-Z]+|\$\d+:\$\d+)$/.test(
            means.slice(from, to),
          ),
        );
      const more = fixed ? this.#takes(sheet, means, deep + 1) : undefined;
      if (!more) return undefined;
      all.push(...more);
    }
    return all;
  }

  /** The formulas of the file whose results the new cells may change. */
  #stale(): { stale: Written[]; any: boolean } {
    const left: Written[] = [];
    for (const sheet of this.sheets) {
      if (!sheet.xml.includes(`<${sheet.prefix}f`)) continue;
      for (const [row, { cells }] of sheet.rows)
        for (const [column, el] of cells) {
          const f = kid(el, `${sheet.prefix}f`);
          if (!f || sheet.made.get(row)?.has(column)) continue;
          this.file.tick();
          const text = this.#formula(sheet, row, column);
          const fills = areaOf(attr(sheet.xml, f, "ref") ?? "");
          const shared = attr(sheet.xml, f, "t") === "shared";
          left.push({
            ...{ sheet, row, column, el },
            takes: text ? this.#takes(sheet, text) : undefined,
            fills: shared ? undefined : fills,
          });
        }
    }
    const changed = new Map<Sheet, Map<number, Set<number>>>();
    const change = (sheet: Sheet, row: number, column: number) => {
      const rows = changed.get(sheet) ?? new Map<number, Set<number>>();
      changed.set(sheet, rows);
      rows.set(row, (rows.get(row) ?? new Set()).add(column));
    };
    for (const sheet of this.sheets)
      for (const [row, cells] of sheet.made)
        for (const column of cells.keys()) change(sheet, row, column);
    const hit = ({ sheet, area }: { sheet: Sheet; area: Area }) => {
      const rows = changed.get(sheet);
      if (!rows) return false;
      const inRow = (columns: Set<number> | undefined) => {
        for (const c of columns ?? []) if (c >= area.column && c <= area.lastColumn) return true;
        return false;
      };
      if (area.lastRow - area.row < rows.size) {
        for (let row = area.row; row <= area.lastRow; row++) if (inRow(rows.get(row))) return true;
        return false;
      }
      for (const [row, columns] of rows)
        if (row >= area.row && row <= area.lastRow && inRow(columns)) return true;
      return false;
    };
    const stale: Written[] = [];
    let rest = left;
    for (let round = 0; rest.length; round++) {
      const next: Written[] = [];
      for (const [i, one] of rest.entries()) {
        if (i % 64 === 0) this.file.tick();
        if (round < MAX_ROUNDS && one.takes && !one.takes.some(hit)) {
          next.push(one);
          continue;
        }
        stale.push(one);
        const { row, column, lastRow, lastColumn } = one.fills ?? {
          ...{ row: one.row, column: one.column, lastRow: one.row, lastColumn: one.column },
        };
        for (const at of one.sheet.rows.keys())
          if (at >= row && at <= lastRow)
            for (const c of one.sheet.rows.get(at)?.cells.keys() ?? [])
              if (c >= column && c <= lastColumn) change(one.sheet, at, c);
      }
      if (next.length === rest.length) break;
      rest = next;
    }
    return { stale, any: left.length > 0 };
  }

  // ---- writing ---------------------------------------------------------------------------------

  #xmlOf({ prefix: p }: Sheet, row: number, column: number, cell: NewCell): string {
    const { formula, type, value, style } = cell;
    const at = `${p}c r="${nameOf(row, column)}"${style === undefined ? "" : ` s="${style}"`}`;
    if (formula !== undefined) return `<${at}><${p}f>${escaped(formula)}</${p}f></${p}c>`;
    if (value === undefined) return style === undefined ? "" : `<${at}/>`;
    if (type === "inlineStr")
      return `<${at} t="inlineStr"><${p}is><${p}t xml:space="preserve">${escaped(value)}</${p}t></${p}is></${p}c>`;
    return `<${at}${type ? ` t="${type}"` : ""}><${p}v>${value}</${p}v></${p}c>`;
  }

  /** The new cells of a sheet in its text. */
  #splices(sheet: Sheet): Splice[] {
    const { xml, prefix: p, data, root } = sheet;
    if (!data || !root) return [];
    const splices: Splice[] = [];
    // an element that holds nothing yet has one tag for two
    const opened = (el: El, inside: string, tag = xml.slice(el.at, el.inner)): Splice =>
      el.end === el.inner
        ? {
            from: el.at,
            to: el.end,
            text: `${tag.replace(/\s*\/>$/, ">")}${inside}</${el.name}>`,
          }
        : { from: el.close, to: el.close, text: inside };
    const had = [...sheet.rows].sort(([a], [b]) => a - b);
    let last = "";
    let next = 0;
    for (const [row, made] of [...sheet.made].sort(([a], [b]) => a - b)) {
      const cells = [...made].sort(([a], [b]) => a - b);
      const line = sheet.rows.get(row);
      if (!line) {
        const text = cells.map(([c, cell]) => this.#xmlOf(sheet, row, c, cell)).join("");
        if (!text) continue;
        while (next < had.length && (had[next]?.[0] as number) < row) next++;
        const before = had[next]?.[1].el;
        const whole = `<${p}row r="${row}">${text}</${p}row>`;
        if (before) splices.push({ from: before.at, to: before.at, text: whole });
        else last += whole;
        continue;
      }
      const tag = xml.slice(line.el.at, line.el.inner).replace(/\sspans="[^"]*"/, "");
      const empty = line.el.end === line.el.inner;
      if (!empty) splices.push({ from: line.el.at, to: line.el.inner, text: tag });
      const own = [...line.cells].sort(([a], [b]) => a - b);
      let end = "";
      let i = 0;
      for (const [column, cell] of cells) {
        const text = this.#xmlOf(sheet, row, column, cell);
        const el = line.cells.get(column);
        while (i < own.length && (own[i]?.[0] as number) < column) i++;
        const before = own[i]?.[1];
        if (el) splices.push({ from: el.at, to: el.end, text });
        else if (before) splices.push({ from: before.at, to: before.at, text });
        else end += text;
      }
      if (end) splices.push(opened(line.el, end, tag));
    }
    if (last) splices.push(opened(data, last));
    const size = kid(root, `${p}dimension`);
    const rows = sheet.filledRows();
    if (size && rows.length) {
      const columns = rows.flatMap((row) => {
        const filled = sheet.filled(row);
        return [filled[0] as number, filled.at(-1) as number];
      });
      const [column, lastColumn] = columns.reduce(
        ([a, b], c) => [Math.min(a, c), Math.max(b, c)] as [number, number],
        [MAX_COLUMN, 0] as [number, number],
      );
      const area = { row: rows[0] as number, column, lastRow: rows.at(-1) as number, lastColumn };
      const text = `<${size.name} ref="${areaName(area)}"/>`;
      splices.push({ from: size.at, to: size.end, text });
    }
    return splices;
  }

  /** The formulas that repeat one that a new cell takes the place of, each written out. */
  *#written(sheet: Sheet): Generator<Splice> {
    if (!sheet.made.size || !sheet.xml.includes('t="shared"')) return;
    for (const [row, { cells }] of sheet.rows)
      for (const [column, el] of cells) {
        const f = kid(el, `${sheet.prefix}f`);
        if (!f || sheet.made.get(row)?.has(column) || attr(sheet.xml, f, "t") !== "shared")
          continue;
        const master = this.#master(sheet, f);
        if (!master || !sheet.made.get(master.row)?.has(master.column)) continue;
        const text = shifted(master.text, row - master.row, column - master.column);
        if (text === undefined)
          throw cannot(1, `${nameOf(master.row, master.column)}, whose formula others repeat`);
        yield { from: f.at, to: f.end, text: `<${f.name}>${escaped(text)}</${f.name}>` };
      }
  }

  /** The file with the new cells, and how many formulas lost their results. */
  write(): { bytes: Uint8Array; stale: number } {
    const { stale, any } = this.#stale();
    let formulas = stale.length;
    let gone = false;
    const results = new Map<Sheet, Set<El>>();
    for (const { sheet, row, column, fills } of stale) {
      const all = results.get(sheet) ?? new Set();
      results.set(sheet, all);
      const area = fills ?? { row, column, lastRow: row, lastColumn: column };
      for (const [at, { cells }] of oneCell(area)
        ? [[row, sheet.rows.get(row) as Row] as const]
        : sheet.rows)
        if (at >= area.row && at <= area.lastRow)
          for (const [c, el] of cells) {
            const v = contains(area, at, c) && kid(el, `${sheet.prefix}v`);
            if (v) all.add(v);
          }
    }
    for (const sheet of this.sheets) {
      for (const [row, cells] of sheet.made)
        for (const [column, cell] of cells) {
          if (cell.formula !== undefined) formulas++;
          const old = sheet.cell(row, column);
          if (old && kid(old, `${sheet.prefix}f`)) gone = true;
        }
      const splices = [
        ...this.#splices(sheet),
        ...this.#written(sheet),
        ...[...(results.get(sheet) ?? [])].map(({ at, end }) => ({ from: at, to: end, text: "" })),
      ];
      if (splices.length) this.file.write(sheet.part, spliced(sheet.xml, splices));
    }
    for (const [part, lastRow] of this.#longer) {
      const xml = this.file.text(part);
      // the table and its filter: the first of the two is the table
      this.file.write(
        part,
        xml.replace(/<(?:\w+:)?(?:table|autoFilter)\s[^<>]*>/g, (tag) =>
          tag.replace(/(\sref="[A-Z]+\d+:[A-Z]+)\d+"/, `$1${lastRow}"`),
        ),
      );
    }
    // the order they were worked out in names cells that have no formula any more
    if (gone) this.file.drop("xl/calcChain.xml");
    // also where none seems to depend on what changed
    if (formulas || any) this.#again();
    return { bytes: this.file.bytes(), stale: formulas };
  }

  /** Has all formulas worked out when the file is opened. */
  #again(): void {
    const xml = this.file.text(BOOK);
    const root = treeOf(xml, this.file.tick);
    const p = root.name.slice(0, root.name.indexOf(":") + 1);
    const known = kid(root, `${p}calcPr`);
    const tag = known
      ? xml.slice(known.at, known.inner).replace(/\sfullCalcOnLoad="[^"]*"/, "")
      : `<${p}calcPr/>`;
    const text = tag.replace(/\s*\/?>$/, ' fullCalcOnLoad="1"/>');
    const before = root.kids.filter(({ name }) =>
      /^(sheets|functionGroups|externalReferences|definedNames)$/.test(name.slice(p.length)),
    );
    const at = before.at(-1)?.end ?? root.close;
    this.file.write(
      BOOK,
      spliced(xml, [known ? { from: known.at, to: known.end, text } : { from: at, to: at, text }]),
    );
  }

  /** The columns of a new sheet as wide as what they hold. */
  widen(sheet: Sheet): void {
    const widths: number[] = [];
    for (const [row, cells] of sheet.made)
      for (const column of cells.keys()) {
        const { text } = this.read(sheet, row, column);
        widths[column] = Math.max(widths[column] ?? 0, ...text.split("\n").map(widthOf));
      }
    if (!widths.length || !sheet.data) return;
    const cols = Array.from(widths, (width = 0, c) => {
      const wide = Math.min(60, Math.max(10, width + 3));
      return `<col min="${c + 1}" max="${c + 1}" width="${wide}" customWidth="1"/>`;
    });
    const at = sheet.data.at;
    sheet.rewrite(
      spliced(sheet.xml, [{ from: at, to: at, text: `<cols>${cols.join("")}</cols>` }]),
    );
  }
}
