// What a note gives its cells: which of its code blocks are cells, its tables and its properties.

import type { PortableTextBlock } from "@portabletext/editor";
import { readProperties, type Value } from "../properties.js";
import type { Cell } from "./protocol.js";

const CELL = /^\s*(js|javascript|ts|typescript|ojs|html)\s+cell(\s+echo)?\s*$/i;
const MODES: Record<string, string> = { javascript: "js", typescript: "ts" };

/** What a code block's language says of a cell: the kind of its code, and whether the code stays
 * in view. Only a block marked `cell` is one: a sample of code in a document never runs. */
export function cellOf(language: string): { mode: string; echo: boolean } | undefined {
  const [, name, echo] = CELL.exec(language) ?? [];
  if (!name) return undefined;
  const mode = name.toLowerCase();
  return { mode: MODES[mode] ?? mode, echo: !!echo };
}

/** A text as a cell reads it: a number when it is one, "12,400" too. */
export function typed(text: string): string | number {
  const said = text.trim();
  const plain = /^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(said) ? said.replaceAll(",", "") : said;
  return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(plain) ? Number(plain) : said;
}

/** The words of a block or of what stands in it. */
function textOf(node: unknown): string {
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (!node || typeof node !== "object") return "";
  const { text, children, value } = node as Record<string, unknown>;
  return typeof text === "string" ? text : textOf(children ?? value);
}

interface Row {
  cells?: { value?: unknown }[];
}
/** A table's rows, each an object by the words of the header. */
function rowsOf(rows: readonly Row[]): Record<string, string | number>[] {
  const [head, ...body] = rows.map((row) => (row.cells ?? []).map((cell) => textOf(cell.value)));
  const names = (head ?? []).map((name, i) => name.trim() || `column ${i + 1}`);
  return body.map((row) => Object.fromEntries(names.map((name, i) => [name, typed(row[i] ?? "")])));
}

function given(value: Value): unknown {
  if (value.kind === "check") return value.on;
  if (value.kind === "list") return value.items.map((item) => typed(item.text));
  if (value.kind === "yaml") return value.yaml;
  // what stands in quotes was meant as a text
  return value.quote ? value.text : typed(value.text);
}

/** The note as its cells are given it. */
export function givenBy(
  blocks: readonly PortableTextBlock[],
  front: string | undefined,
): { cells: Cell[]; values: { tables: object; properties: object } } {
  const cells: Cell[] = [];
  const tables = new Map<string, unknown>();
  let heading = "Table";
  for (const block of blocks) {
    const { _type, _key, style, language, code, rows } = block as unknown as Record<
      string,
      unknown
    > & {
      _key: string;
    };
    if (_type === "code") {
      const cell = cellOf(String(language ?? ""));
      if (cell) cells.push({ id: _key, mode: cell.mode, code: String(code ?? "") });
    } else if (_type === "table") {
      let name = heading;
      for (let n = 2; tables.has(name); n++) name = `${heading} ${n}`;
      tables.set(name, rowsOf((rows ?? []) as Row[]));
    } else if (/^h[1-6]$/.test(String(style))) heading = textOf(block).trim() || "Table";
  }
  const properties = (front ? readProperties(front) : undefined) ?? [];
  return {
    cells,
    values: {
      tables: Object.fromEntries(tables),
      properties: Object.fromEntries(
        properties.flatMap(({ key, value }) => (key && value ? [[key, given(value)]] : [])),
      ),
    },
  };
}
