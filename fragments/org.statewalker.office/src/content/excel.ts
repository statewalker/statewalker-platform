// An Excel workbook's content: its sheets' cells as a reader sees them, dates and percentages
// included; a formula where the file holds no result of it.

import { type Archive, TooLarge } from "@statewalker/fragment.compare/archive";
import { attribute, decode, tagsOf, targets } from "@statewalker/fragment.compare/xml";
import type { ContentDocument } from "@statewalker/system.files/api";
import { type Sheet, workbookDocument } from "./grid.js";
import type { Source } from "./model.js";

type Format = "date" | "time" | "elapsed" | "date-time" | "percent";

/** What a number format's code shows; undefined for a plain number. */
function formatOf(code: string): Format | undefined {
  // without its texts, colours and escaped characters
  const bare = code
    .slice(0, 255)
    .replace(/"[^"]*"|\[(?!(?:h+|m+|s+)\])[^\]]*\]|\\./gi, "")
    .split(";")[0] as string;
  if (/general/i.test(bare)) return undefined;
  const date = /[yd]/i.test(bare);
  const time = /[hs]/i.test(bare);
  if (date) return time ? "date-time" : "date";
  if (time) return bare.includes("[") ? "elapsed" : "time";
  if (/m/i.test(bare)) return "date";
  return bare.includes("%") ? "percent" : undefined;
}

const builtin = (id: number): Format | undefined => {
  if ((id >= 14 && id <= 17) || (id >= 27 && id <= 31) || (id >= 50 && id <= 58)) return "date";
  if (id === 22) return "date-time";
  if (id === 46) return "elapsed";
  if ((id >= 18 && id <= 21) || (id >= 45 && id <= 47)) return "time";
  return id === 9 || id === 10 ? "percent" : undefined;
};

export interface CellStyle {
  format: Format | undefined;
  /** What is typed in such a cell stays text. */
  text: boolean;
  /** It says nothing of how a number is shown. */
  plain: boolean;
}

/** What each cell style says of a cell's value, by its index. */
export function cellStyles(archive: Archive): CellStyle[] {
  const codes = new Map<number, string>();
  const found: CellStyle[] = [];
  let cells = false;
  for (const { local, tag, opens, closes } of tagsOf(archive, "xl/styles.xml")) {
    if (local === "cellXfs") cells = !closes;
    else if (!opens) continue;
    else if (local === "numFmt")
      codes.set(Number(attribute(tag, "numFmtId")), attribute(tag, "formatCode") ?? "");
    else if (local === "xf" && cells) {
      const id = Number(attribute(tag, "numFmtId") ?? 0);
      const code = codes.get(id);
      found.push({
        format: code === undefined ? builtin(id) : formatOf(code),
        text: id === 49 || code === "@",
        plain: id === 0 || /^general$/i.test(code ?? ""),
      });
    }
  }
  return found;
}

const DAY = 86_400_000;

/** A number as its format shows it. */
export function shown(value: string, format: Format | undefined, from1904: boolean): string {
  const n = Number(value);
  if (!format || !value || !Number.isFinite(n)) return value;
  if (format === "elapsed") {
    const seconds = Math.round(Math.abs(n) * 86_400);
    const two = (part: number) => String(Math.floor(part)).padStart(2, "0");
    const parts = [Math.floor(seconds / 3600), two((seconds / 60) % 60), two(seconds % 60)];
    return `${n < 0 ? "-" : ""}${parts.join(":")}`;
  }
  if (format === "percent") return `${Number((n * 100).toPrecision(12))}%`;
  // Excel counts a 29 February 1900 that never was
  const days = from1904 ? n + 1462 : n < 60 ? n + 1 : n;
  const date = new Date(Math.round((days - 25_569) * DAY));
  if (Number.isNaN(date.getTime()) || n < 0) return value;
  const iso = date.toISOString();
  const time = iso.slice(11, 19).replace(/:00$/, "");
  if (format === "time") return time;
  return format === "date" ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${time}`;
}

/** The strings the cells share, by their index: they count where a cell shows them. A run's reading aid (`rPh`) is no text of it. */
export function sharedStrings({ archive }: Pick<Source, "archive">): string[] {
  const strings: string[] = [];
  let now = "";
  let aid = false;
  for (const { local, opens, closes, words } of tagsOf(archive, "xl/sharedStrings.xml")) {
    if (local === "rPh") aid = !closes;
    else if (local === "si") {
      if (closes) strings.push(now);
      now = "";
    } else if (local === "t" && opens && !aid) now += decode(words);
  }
  return strings;
}

/** A cell's column from 0 ("B7" is 1); undefined for no cell's name. */
function columnOf(name: string | undefined): number | undefined {
  const letters = /^([A-Z]{1,3})\d+$/.exec(name ?? "")?.[1];
  if (!letters) return undefined;
  let n = 0;
  for (const letter of letters) n = n * 26 + letter.charCodeAt(0) - 64;
  return n - 1;
}

export function excel(source: Source): ContentDocument | undefined {
  const sheets = excelSheets(source);
  return sheets && workbookDocument(sheets, source.budget);
}

/** The sheets' cells, as the content says them. */
export function excelSheets(source: Source): Sheet[] | undefined {
  const { archive, budget } = source;
  const shared = sharedStrings(source);
  const styles = cellStyles(archive);
  const paths = targets(archive, "xl/workbook.xml");
  const listed: { name: string; part: string }[] = [];
  let from1904 = false;
  for (const { local, opens, tag } of tagsOf(archive, "xl/workbook.xml")) {
    if (!opens) continue;
    if (local === "workbookPr") from1904 = /^(1|true)$/.test(attribute(tag, "date1904") ?? "");
    if (local !== "sheet") continue;
    budget.item();
    listed.push({
      name: attribute(tag, "name") ?? "",
      part: paths.get(attribute(tag, "r:id") ?? "") ?? "",
    });
  }
  if (!listed.length) return undefined;
  const sheets: Sheet[] = [];
  for (const { name, part } of listed) {
    const rows: Sheet["rows"] = [];
    let cells = new Map<number, string>();
    let at = 0;
    let column = -1;
    let type: string | undefined;
    let style: Format | undefined;
    let value = "";
    let formula = "";
    let inline = "";
    let aid = false;
    const close = () => {
      if (cells.size) rows.push({ at, cells });
      cells = new Map();
    };
    for (const { local, tag, opens, closes, words } of tagsOf(archive, part)) {
      if (local === "row") {
        if (opens) {
          close();
          // a row or a cell that does not say where it is follows the one before
          at = Number(attribute(tag, "r")) || at + 1;
          column = -1;
        }
      } else if (local === "c") {
        if (opens) {
          column = columnOf(attribute(tag, "r")) ?? column + 1;
          type = attribute(tag, "t");
          style = styles[Number(attribute(tag, "s") ?? -1)]?.format;
        }
        if (closes) {
          let text = value;
          if (type === "s") text = (value && shared[Number(value)]) || "";
          else if (type === "inlineStr") text = inline;
          else if (type === "b") text = value === "1" ? "TRUE" : value && "FALSE";
          else if (type === undefined || type === "n") text = shown(value, style, from1904);
          if (!text && formula) text = `=${formula}`;
          if (text.trim()) {
            budget.item();
            budget.text(text.length);
            cells.set(column, text);
          }
          value = formula = inline = "";
        }
      } else if (local === "rPh") aid = !closes;
      else if (!opens) continue;
      else if (local === "v") value = decode(words);
      else if (local === "f") formula = decode(words);
      else if (local === "t" && !aid) {
        inline += decode(words);
        if (inline.length > 100_000) throw new TooLarge();
      }
    }
    close();
    sheets.push({ name, rows });
  }
  return sheets;
}
