// What a cell may use, as code around it: the libraries every cell has, the note's tables and
// properties, and what the note's other cells define. The help of a language reads it before the
// cell's own code; without one, its names are offered as they are.

import type { PortableTextBlock } from "@portabletext/editor";
import { cellIn, givenBy } from "./note.js";

/** The libraries a cell has without an import, by the name it uses and the package they are. */
const LIBRARIES = {
  Plot: "@observablehq/plot",
  Inputs: "@observablehq/inputs",
  d3: "d3",
  htl: "htl",
} as const;

/** Names the runtime gives beside them. */
const GIVEN = ["display", "view", "html", "svg", "tables", "properties", "now", "width"] as const;

const languageAt = (block: PortableTextBlock | undefined) =>
  String((block as { language?: unknown } | undefined)?.language ?? "");

/** Whether cells of a mode are JavaScript or TypeScript as those are written. */
const isScript = (mode: string | undefined) => mode === "js" || mode === "ts";

/** A table's first rows, or the properties, as the code of a value: what is in them says its type. */
const sample = (value: unknown) =>
  JSON.stringify(value, (_key, entry) => (Array.isArray(entry) ? entry.slice(0, 5) : entry)) ??
  "undefined";

/** The code around the cell `key` of `blocks`; none around code that is no cell. */
export function aroundCell(
  blocks: readonly PortableTextBlock[],
  front: string | undefined,
  key: string,
  paged = false,
): { before: string; after: string } {
  const own = blocks.find((block) => block._key === key);
  if (!isScript(cellIn(languageAt(own), paged)?.mode)) return { before: "", after: "" };
  const { cells, values } = givenBy(blocks, front, paged);
  const at = cells.findIndex((cell) => cell.id === key);
  const code = (from: typeof cells) =>
    from.flatMap((cell) => (isScript(cell.mode) ? [`${cell.code}\n;`] : [])).join("\n");
  const all = code(cells);
  const libraries = Object.entries(LIBRARIES).map(([name, from]) =>
    // its types are got only for a note that uses it
    new RegExp(`\\b${name}\\b`).test(all)
      ? `import * as ${name} from "${from}";`
      : `const ${name} = {};`,
  );
  return {
    before: [
      ...libraries,
      "const display = (value) => value;",
      "const view = (input) => input.value;",
      "const html = (strings, ...values) => document.createElement('div');",
      "const svg = (strings, ...values) => document.createElementNS('http://www.w3.org/2000/svg', 'g');",
      `const tables = ${sample(values.tables)};`,
      `const properties = ${sample(values.properties)};`,
      "const now = Date.now(), width = 640;",
      code(cells.slice(0, at)),
    ].join("\n"),
    after: code(cells.slice(at + 1)),
  };
}

/** The names a cell's code gives the others: what it declares at its start of a line. */
export function namesIn(code: string): string[] {
  const found = new Set<string>();
  for (const [, one, many] of code.matchAll(
    /^(?:export\s+)?(?:(?:const|let|var|class|(?:async\s+)?function\*?|viewof|mutable)\s+(?:([\w$]+)|[{[]([^}\]=]*)[}\]]))/gm,
  )) {
    if (one) found.add(one);
    for (const name of (many ?? "").split(",")) {
      const said = /([\w$]+)\s*$/.exec(name)?.[1];
      if (said) found.add(said);
    }
  }
  // Observable's own: `name = value`
  for (const [, name] of code.matchAll(/^(?:(?:viewof|mutable)\s+)?([\w$]+)\s*=(?![=>])/gm))
    if (name) found.add(name);
  return [...found];
}

/** A name a cell may use, and where it is from. */
export interface GivenName {
  label: string;
  type: "variable" | "namespace" | "function" | "property";
  /** `tables` for `tables.Costs`. */
  of?: string;
}

/** The names the cell `key` may use. */
export function namesFor(
  blocks: readonly PortableTextBlock[],
  front: string | undefined,
  key: string,
  paged = false,
): GivenName[] {
  if (!cellIn(languageAt(blocks.find((block) => block._key === key)), paged)) return [];
  const { cells, values } = givenBy(blocks, front, paged);
  const members = (of: "tables" | "properties") =>
    Object.keys(values[of]).map((label): GivenName => ({ label, type: "property", of }));
  return [
    ...cells
      .filter((cell) => cell.id !== key && cell.mode !== "html")
      .flatMap((cell) => namesIn(cell.code))
      .map((label): GivenName => ({ label, type: "variable" })),
    ...Object.keys(LIBRARIES).map((label): GivenName => ({ label, type: "namespace" })),
    ...GIVEN.map(
      (label): GivenName => ({
        label,
        type: /^(display|view|html|svg)$/.test(label) ? "function" : "variable",
      }),
    ),
    ...members("tables"),
    ...members("properties"),
  ];
}
