// A formula read as far as a change needs: which cells it takes, whether Excel would take it (one
// that is badly formed makes Excel call the whole file damaged), and the same formula for a cell
// further down or to the right.

/** Some cells of a sheet: rows from 1, columns from 0, both ends in. */
export interface Area {
  row: number;
  column: number;
  lastRow: number;
  lastColumn: number;
}
export const MAX_ROW = 1_048_576;
export const MAX_COLUMN = 16_383;

/** "B" for 1. */
export function letters(column: number): string {
  let name = "";
  for (let n = column + 1; n > 0; n = Math.floor((n - 1) / 26))
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}
const columnAt = (name: string) => {
  let n = 0;
  for (const letter of name.toUpperCase()) n = n * 26 + letter.charCodeAt(0) - 64;
  return n - 1;
};
export const nameOf = (row: number, column: number) => `${letters(column)}${row}`;

/** The cells "B7", "A1:C5", "A:C" or "2:4" name; undefined for none. */
export function areaOf(name: string): Area | undefined {
  const [, c1 = "", r1 = "", second, c2 = "", r2 = ""] =
    /^\$?([A-Z]{1,3})?\$?(\d{1,7})?(:\$?([A-Z]{1,3})?\$?(\d{1,7})?)?$/i.exec(name) ?? [];
  if (!c1 && !r1) return undefined;
  // both ends alike: cells, whole columns or whole rows, which are ranges
  if (second ? !c1 !== !c2 || !r1 !== !r2 : !c1 || !r1) return undefined;
  const rows = r1 ? [Number(r1), Number(second ? r2 : r1)] : [1, MAX_ROW];
  const columns = c1 ? [columnAt(c1), columnAt(second ? c2 : c1)] : [0, MAX_COLUMN];
  const [row, lastRow] = rows.sort((a, b) => a - b) as [number, number];
  const [column, lastColumn] = columns.sort((a, b) => a - b) as [number, number];
  if (row < 1 || lastRow > MAX_ROW || lastColumn > MAX_COLUMN) return undefined;
  return { row, column, lastRow, lastColumn };
}
export const contains = (a: Area, row: number, column: number) =>
  row >= a.row && row <= a.lastRow && column >= a.column && column <= a.lastColumn;
export const oneCell = (a: Area) => a.row === a.lastRow && a.column === a.lastColumn;
export const areaName = (a: Area) =>
  nameOf(a.row, a.column) + (oneCell(a) ? "" : `:${nameOf(a.lastRow, a.lastColumn)}`);

export interface Formula {
  /** The cells it names, and where in its text (the sheet's name apart). */
  cells: { sheet?: string; area: Area; from: number; to: number }[];
  /** The names it uses: of cells, of tables. */
  names: string[];
  tables: string[];
  functions: { name: string; from: number }[];
  /** Whether it may take cells that its text does not name. */
  vague: boolean;
  /** Why it cannot be read to its end. */
  wrong?: string;
  /** Why Excel would not take it, though it is read. */
  misfit?: string;
}

const NAME = "[\\p{L}_\\\\][\\p{L}\\p{N}_.\\\\?]*";
const at = (pattern: string) => new RegExp(pattern, "uy");
const ITEM =
  '\\s*(?:"[^"]*(?:""[^"]*)*"|[-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?|[Tt][Rr][Uu][Ee]|[Ff][Aa][Ll][Ss][Ee]|#[A-Z/0!?]+)\\s*';
const PIECES = {
  text: at('"(?:[^"]|"")*"'),
  constant: at("#(?:REF!|N/A|NAME\\?|VALUE!|DIV/0!|NUM!|NULL!)"),
  // only constants, parted by commas and lines by semicolons
  array: at(`\\{${ITEM}(?:[,;]${ITEM})*\\}`),
  sheet: at(`(?:'((?:[^']|'')+)'|(${NAME}))!`),
  cells: at(
    "\\$?[A-Za-z]{1,3}\\$?\\d{1,7}(?::\\$?[A-Za-z]{1,3}\\$?\\d{1,7})?(?![\\p{L}\\p{N}_.(!\\[\\\\?])|\\$?[A-Za-z]{1,3}:\\$?[A-Za-z]{1,3}(?![\\p{L}\\p{N}_.(!\\[$])|\\$?\\d{1,7}:\\$?\\d{1,7}(?![\\p{L}\\p{N}_.(!])",
  ),
  number: at("(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?"),
  function: at(`(${NAME})\\(`),
  name: at(NAME),
  operator: at("<=|>=|<>|[-+*/^&=<>:]"),
  space: at("\\s+"),
};

/** Functions that find their cells while they run, or stretch a range to the size of another. */
const FINDS = /^(SUMIF|AVERAGEIF|INDIRECT|OFFSET|INDEX|CHOOSE|GETPIVOTDATA|CELL)$/;

/** How many arguments common functions take: Excel opens no file with
 * another count. */
const COUNTS = new Map<string, [number, number]>();
for (const [names, least, most] of [
  ["ABS INT SQRT LEN TRIM UPPER LOWER PROPER VALUE NOT YEAR MONTH DAY HOUR MINUTE SECOND", 1, 1],
  ["SUMIFS AVERAGEIFS MAXIFS MINIFS", 3, 255],
  ["COUNTIFS IFS CHOOSE SUBTOTAL", 2, 255],
  ["AGGREGATE SWITCH TEXTJOIN", 3, 255],
  ["INDEX", 2, 4],
  ["INDIRECT HYPERLINK CONCAT", 1, 255],
  ["OFFSET", 3, 5],
  ["TODAY NOW RAND PI NA", 0, 0],
  [
    "SUM AVERAGE MIN MAX COUNT COUNTA PRODUCT MEDIAN AND OR CONCATENATE SUMPRODUCT STDEV VAR",
    1,
    255,
  ],
  ["ISBLANK ISNUMBER ISTEXT ISERROR ISNA COUNTBLANK TRANSPOSE EXP LN ROWS COLUMNS", 1, 1],
  ["LEFT RIGHT WEEKDAY WEEKNUM TRUNC LOG", 1, 2],
  ["ROUND ROUNDUP ROUNDDOWN MOD POWER COUNTIF IFERROR IFNA TEXT EDATE EOMONTH LARGE SMALL", 2, 2],
  ["DAYS PERCENTILE QUARTILE CEILING FLOOR", 2, 2],
  ["IF SUMIF AVERAGEIF MATCH FIND SEARCH RANK NETWORKDAYS WORKDAY", 2, 3],
  ["MID DATE TIME DATEDIF", 3, 3],
  ["VLOOKUP HLOOKUP SUBSTITUTE", 3, 4],
  ["PMT FV PV", 3, 5],
  ["XLOOKUP", 3, 6],
  ["REPLACE", 4, 4],
] as const)
  for (const name of names.split(" ")) COUNTS.set(name, [least, most]);

/** The longest text in a formula, and the longest formula read: Excel's own limit, with room for
 * the longer names a file gives to functions. */
const MAX_TEXT = 255;
export const MAX_READ = 32_768;

/** The formula `text`, without its "=". */
export function readFormula(text: string): Formula {
  const found: Formula = { cells: [], names: [], tables: [], functions: [], vague: false };
  const wrong = (why: string): Formula => ({ ...found, vague: true, wrong: why });
  if (text.length > MAX_READ) return wrong("it is too long");
  let i = 0;
  const take = (kind: keyof typeof PIECES) => {
    const pattern = PIECES[kind];
    pattern.lastIndex = i;
    const match = pattern.exec(text);
    if (match) i = pattern.lastIndex;
    return match;
  };
  /** What is open: a function's arguments, or a bracket alone, which has no name. */
  const open: { name?: string; count: number }[] = [];
  let value = true;
  /** Whether what stands before names cells, and what comes must: a space takes what both have. */
  let cells = false;
  let must = false;
  while (i < text.length) {
    const spaced = !!take("space");
    if (i >= text.length) break;
    const c = text[i] as string;
    if (c === ")") {
      const what = open.pop();
      if (!what || must || (value && what.name === undefined))
        return wrong("a bracket too many, or an empty one");
      if (what.name !== undefined) {
        const none = value && !what.count;
        const count = none ? 0 : what.count + 1;
        const [least, most] = COUNTS.get(what.name) ?? [0, 255];
        if (count < least || count > most) found.misfit ??= `${what.name} takes other arguments`;
      }
      i++;
      value = false;
      cells = what.name === undefined;
    } else if (c === ",") {
      const last = open.at(-1);
      if (!last || must || (value && last.name === undefined)) return wrong("a comma out of place");
      last.count++;
      i++;
      value = true;
    } else if (!value) {
      if (c === "%") {
        i++;
        cells = false;
      } else if (take("operator")) {
        if (c === ":") found.vague = true;
        value = true;
      } else if (spaced && cells && /[\p{L}\d_$'\\(]/u.test(c)) {
        value = true;
        must = true;
      } else return wrong(c === ";" ? "arguments are parted by commas" : `"${c}" out of place`);
    } else if (!must && (c === "+" || c === "-")) i++;
    else if (c === "(") {
      open.push({ count: 0 });
      must = false;
      i++;
    } else if (!must && (c === '"' || c === "#" || c === "{")) {
      const said = take("text");
      if (said && said[0].length > MAX_TEXT + 2) return wrong(`a text of over ${MAX_TEXT} letters`);
      if (!said && !take("constant") && !take("array"))
        return wrong(c === "{" ? "only constants stand in { }" : `"${c}" out of place`);
      value = cells = false;
    } else {
      const named = take("sheet");
      const sheet = named ? (named[1]?.replaceAll("''", "'") ?? named[2]) : undefined;
      const start = i;
      const area = areaOf(take("cells")?.[0] ?? "");
      if (area) {
        found.cells.push({ ...(sheet ? { sheet } : {}), area, from: start, to: i });
        cells = true;
      } else {
        i = start;
        const call = !sheet && !must && take("function");
        if (call) {
          const name = (call[1] as string).toUpperCase();
          found.functions.push({ name, from: start });
          if (FINDS.test(name)) found.vague = true;
          open.push({ name: name.replace(/^(_XLFN\.|_XLWS\.)+/, ""), count: 0 });
          continue;
        }
        cells = false;
        if (must || !(sheet ? take("constant") : take("number"))) {
          const name = take("name")?.[0];
          if (!name) return wrong(`"${c}" out of place`);
          cells = !/^(TRUE|FALSE)$/i.test(name);
          if (must && !cells) return wrong(`"${name}" out of place`);
          if (text[i] === "[") {
            if (text[i + 1] === "@")
              return wrong("a cell of the same row is written Table[[#This Row],[Column]]");
            // a table's cells: its brackets hold others, and ' makes the next letter plain
            let depth = 0;
            do {
              if (text[i] === "'") i++;
              else if (text[i] === "[") depth++;
              else if (text[i] === "]") depth--;
              i++;
            } while (depth && i < text.length);
            if (depth) return wrong("a bracket that does not close");
            found.tables.push(name);
          } else if (cells) found.names.push(name);
        }
      }
      value = must = false;
    }
  }
  if (open.length) return wrong("a bracket that does not close");
  return value ? wrong("it ends too early") : found;
}

/** The formula for a cell `rows` further down and `columns` to the right; undefined when it cannot
 * be read. */
export function shifted(text: string, rows: number, columns: number): string | undefined {
  const { cells, wrong } = readFormula(text);
  if (wrong) return undefined;
  let made = "";
  let done = 0;
  for (const { from, to } of cells) {
    let off = false;
    const next = text
      .slice(from, to)
      .replace(/(\$?)([A-Za-z]{1,3})?(\$?)(\d+)?/g, (all, a: string, c = "", b: string, r = "") => {
        if (!c && !r) return all;
        // the $ before a row alone is the first one
        const [fixedColumn, fixedRow] = c ? [a, b] : ["", a || b];
        const column = c && !fixedColumn ? columnAt(c) + columns : c ? columnAt(c) : 0;
        const row = r && !fixedRow ? Number(r) + rows : Number(r || 1);
        if (column < 0 || column > MAX_COLUMN || row < 1 || row > MAX_ROW) off = true;
        return `${fixedColumn}${c && letters(Math.max(0, column))}${fixedRow}${r && row}`;
      });
    made += text.slice(done, from) + (off ? "#REF!" : next);
    done = to;
  }
  return made + text.slice(done);
}

// ---- what a file calls the functions ----------------------------------------------------------

/** Functions Excel got after the format was made: a file names them so. */
const LATER = new Set(
  "CONCAT IFNA IFS MAXIFS MINIFS SWITCH TEXTJOIN XLOOKUP XMATCH DAYS NUMBERVALUE ISFORMULA FORMULATEXT SHEET SHEETS XOR ARABIC BASE DECIMAL PDURATION RRI UNICHAR UNICODE ENCODEURL TEXTBEFORE TEXTAFTER ACOT ACOTH COT COTH CSC CSCH SEC SECH COMBINA PERMUTATIONA GAMMA GAUSS PHI MUNIT ISOWEEKNUM BITAND BITOR BITXOR BITLSHIFT BITRSHIFT AGGREGATE ARRAYTOTEXT VALUETOTEXT FILTERXML IMTAN IMSEC IMCSC IMCOT IMSINH IMCOSH IMSECH IMCSCH".split(
    " ",
  ),
);
/** Those with a point in their names that it always had. */
const EARLY = /^(ERROR\.TYPE|ISO\.CEILING|NETWORKDAYS\.INTL|WORKDAY\.INTL)$/;
/** Their results fill cells beside theirs, or name things: a file says more of them than a formula. */
const SPILLS =
  /^(FILTER|SORT|SORTBY|UNIQUE|SEQUENCE|RANDARRAY|LET|LAMBDA|MAP|REDUCE|SCAN|BYROW|BYCOL|MAKEARRAY|VSTACK|HSTACK|TOCOL|TOROW|WRAPROWS|WRAPCOLS|TAKE|DROP|EXPAND|CHOOSECOLS|CHOOSEROWS|TEXTSPLIT|GROUPBY|PIVOTBY)$/;
/** They would send what a cell holds elsewhere, or run other programs. */
const REACHES = /^(WEBSERVICE|IMAGE|RTD|CALL|REGISTER(\.ID)?|EXEC|STOCKHISTORY|SQL\.REQUEST)$/;

/** Why a formula with these functions is not written; undefined where it can be. */
export function unwritable({ functions }: Formula): string | undefined {
  for (const { name } of functions) {
    const bare = name.replace(/^(_XLFN\.|_XLWS\.|_XLL\.)+/, "");
    if (SPILLS.test(bare)) return `a formula with ${bare}, which can't be written here`;
    if (REACHES.test(bare)) return `a formula with ${bare}, which reaches outside of the file`;
  }
  return undefined;
}

/** A formula as a file has it: its functions by the names the format gives them. */
export function stored(text: string, { functions }: Formula): string {
  let made = "";
  let done = 0;
  for (const { name, from } of functions) {
    const prefix =
      LATER.has(name) || (name.includes(".") && !/^_XL/.test(name) && !EARLY.test(name));
    made += `${text.slice(done, from)}${prefix ? "_xlfn." : ""}${/^_XL/.test(name) ? text.slice(from, from + name.length) : name}`;
    done = from + name.length;
  }
  return made + text.slice(done);
}
/** A file's formula as a person writes it. */
export const spoken = (text: string) => text.replace(/\b_xl(?:fn|ws)\./g, "");
