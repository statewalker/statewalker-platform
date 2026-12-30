// The packages of a site (statewalker/statewalker-root#1165): the CDN's modules, styles and files
// that its pages read, each fetched once and kept, and written into the site (`packagePath`) with
// what it refers to named there. Here is what is asked of a file of the CDN, in the fragment's
// server part, which holds the reader of imports; ./site-packages.ts follows them.

import { parse } from "es-module-lexer/js";

/** A place in a file that names another of the CDN. */
export interface Ref {
  /** The other's address. */
  url: string;
  start: number;
  end: number;
  /** `import`: the words of an import; `dynamic`: of an import() call; `address`: a whole string,
   * read as an address; `beside`: the words of `new URL("…", import.meta.url)`, or of a style's
   * `url()`; `folder`: the start of a template that ends with a file's name. */
  as: "import" | "dynamic" | "address" | "beside" | "folder";
}

/** A file of the CDN. */
export interface Package {
  /** Where it was in the end: what it names is relative to it. */
  url: string;
  bytes: Uint8Array;
  refs: Ref[];
}
/** A file, or why there is none. */
export type FetchedPackage = Package | { failure: string };

/** The largest file taken into a site, in bytes. */
export const MAX_PACKAGE = 12_000_000;
const PATIENCE = 30_000;

const FILE = /\.(css|js|mjs|wasm|json|csv|png|svg|gif|woff2)$/;

const within = (url: string, base: string, origin: string): string | undefined => {
  try {
    const at = new URL(url, base);
    return at.origin === origin ? at.href.replace(/#.*$/, "") : undefined;
  } catch {
    return undefined;
  }
};

/** What a style sheet names: its imports, its images, and the one form of a font every browser reads. */
export function styleRefs(text: string, base: string, origin: string): Ref[] {
  const refs: Ref[] = [];
  for (const m of text.matchAll(/(\burl\(\s*["']?|@import\s+["'])([^"')\s]+)/g)) {
    const [, before = "", name = ""] = m;
    if (/^(data:|#)/.test(name) || /\.(woff|ttf|eot|otf)([?#].*)?$/.test(name)) continue;
    const url = within(name, base, origin);
    const start = m.index + before.length;
    if (url) refs.push({ url, start, end: start + name.length, as: "beside" });
  }
  return refs;
}

/** What a module names. */
export function moduleRefs(code: string, base: string, origin: string): Ref[] {
  const refs: Ref[] = [];
  const [imports] = parse(code);
  for (const { n, s, e, d } of imports) {
    if (n === undefined) continue;
    const url = within(n, base, origin);
    // a dynamic import's place has its quotes
    if (url && d > -1) refs.push({ url, start: s + 1, end: e - 1, as: "dynamic" });
    else if (url && d === -1) refs.push({ url, start: s, end: e, as: "import" });
  }
  const taken = refs.map(({ start, end }) => [start, end] as const);
  const free = (start: number, end: number) =>
    taken.every(([from, to]) => from >= end || to <= start);
  for (const m of code.matchAll(
    /(\bnew URL\(\s*["'`])([^"'`\s\\$]+)["'`]\s*,\s*import\.meta\.url/g,
  )) {
    const [, before = "", name = ""] = m;
    const url = within(name, base, origin);
    const start = m.index + before.length;
    if (url) refs.push({ url, start, end: start + name.length, as: "beside" });
  }
  for (const m of code.matchAll(/(["'`])(https:\/\/[^"'`\s\\$<>]+)(\1|\$\{)/g)) {
    const [whole, , name = "", after] = m;
    const start = m.index;
    const end = start + whole.length;
    const url = within(name, base, origin);
    if (!url || !free(start, end)) continue;
    const { pathname } = new URL(url);
    if (after === "${") {
      if (name.endsWith("/")) refs.push({ url, start: start + 1, end: end - 2, as: "folder" });
    } else if (FILE.test(pathname) || /.\/$/.test(pathname))
      refs.push({ url, start, end, as: "address" });
  }
  return refs.sort((a, b) => a.start - b.start);
}

const tooLarge = (size: number) => `it has ${Math.ceil(size / 1_000_000)} MB, too many for a site`;

/** The file `url` of the CDN at `origin`. */
export async function fetchPackage(url: string, origin: string): Promise<FetchedPackage> {
  try {
    if (new URL(url).origin !== origin) return { failure: "another server's" };
    const res = await fetch(url, { signal: AbortSignal.timeout(PATIENCE) });
    if (!res.ok) return { failure: `the answer was ${res.status}` };
    const at = res.url || url;
    if (new URL(at).origin !== origin) return { failure: "it is another server's" };
    const size = Number(res.headers.get("content-length"));
    if (size > MAX_PACKAGE) {
      await res.body?.cancel();
      return { failure: tooLarge(size) };
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > MAX_PACKAGE) return { failure: tooLarge(bytes.length) };
    const type = res.headers.get("content-type") ?? "";
    const style = /\bcss\b/.test(type);
    // a script asked for as it is (`?raw`: a worker's) names nothing here
    if (!style && (!/javascript/.test(type) || /[?&]raw\b/.test(url)))
      return { url: at, bytes, refs: [] };
    // its source map stays with the CDN
    const text = new TextDecoder()
      .decode(bytes)
      .replace(/\n?(\/\/|\/\*)# sourceMappingURL=[^\n]*\s*$/, "\n");
    return {
      url: at,
      bytes: new TextEncoder().encode(text),
      refs: (style ? styleRefs : moduleRefs)(text, at, origin),
    };
  } catch (e) {
    return { failure: String((e as Error)?.message ?? e) };
  }
}

/** What notebook-kit's runtime loads when a cell reads a name of its library. */
const LIBRARY: Record<string, string[]> = {
  _: ["lodash"],
  aq: ["arquero"],
  Arrow: ["apache-arrow@17.0.0"],
  d3: ["d3"],
  dot: ["stdlib/dot"],
  duckdb: ["@duckdb/duckdb-wasm@1.32.0"],
  DuckDBClient: ["stdlib/duckdb"],
  echarts: ["echarts"],
  Flechette: ["@uwdata/flechette"],
  htl: ["htl"],
  html: ["htl"],
  svg: ["htl"],
  Inputs: ["stdlib/inputs"],
  L: ["stdlib/leaflet"],
  mapboxgl: ["stdlib/mapboxgl"],
  md: ["stdlib/md"],
  mermaid: ["stdlib/mermaid"],
  Plot: ["@observablehq/plot"],
  React: ["react"],
  ReactDOM: ["react-dom/client"],
  JSX: ["react/jsx-runtime"],
  SQLite: ["stdlib/sqlite"],
  SQLiteDatabaseClient: ["stdlib/sqlite"],
  tex: ["stdlib/tex"],
  topojson: ["topojson-client"],
  vgplot: ["@uwdata/vgplot"],
  vl: ["stdlib/vega-lite"],
};
/** And when a file is read as something: `FileAttachment("a.csv").csv()`. */
const READ: [RegExp, string[]][] = [
  [/\.(csv|tsv|dsv)\s*\(/, ["d3-dsv"]],
  [/\.arrow\s*\(/, ["@uwdata/flechette"]],
  [
    /\.parquet\s*\(/,
    ["@uwdata/flechette", "parquet-wasm", "parquet-wasm/esm/parquet_wasm_bg.wasm"],
  ],
  [/\.arquero\s*\(/, ["arquero", "d3-dsv", "@uwdata/flechette", "parquet-wasm"]],
  [/\.(duckdb|sql)\s*\(/, ["stdlib/duckdb"]],
  [/\.sqlite\s*\(/, ["stdlib/sqlite"]],
  [/\.zip\s*\(/, ["stdlib/zip"]],
  [/\.xlsx\s*\(/, ["stdlib/xlsx"]],
];
const DATASETS =
  /^(aapl|alphabet|cars|citywages|diamonds|flare|industries|miserables|olympians|penguins|pizza|weather)$/;

/** What of notebook-kit's library the cells that read `names`, and `code`, need. */
export function libraryOf(names: Iterable<string>, code: string): string[] {
  const needs = new Set<string>();
  for (const name of names) {
    if (Object.hasOwn(LIBRARY, name)) for (const one of LIBRARY[name] ?? []) needs.add(one);
    if (DATASETS.test(name)) for (const one of ["d3-dsv", `sample:${name}`]) needs.add(one);
  }
  for (const [reads, them] of READ) if (reads.test(code)) for (const one of them) needs.add(one);
  return [...needs].sort();
}
