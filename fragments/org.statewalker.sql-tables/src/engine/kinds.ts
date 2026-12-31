// The kinds of files that are tables, by their names.

export type Kind = "csv" | "parquet" | "xlsx" | "json" | "arrow";

/** The most bytes of files the page reads. */
export const PAGE_BYTES = 1_000_000_000;

/** How the name of a database of files ends, and of a query kept in a file. */
export const DATABASE = ".database.json";
export const isDatabase = (name: string) => name.toLowerCase().endsWith(DATABASE);
export const isQuery = (name: string) => /\.sql$/i.test(name);

/** The kind of a file; undefined for one that is no table, "xls" for Excel's old format. */
export function kindOf(name: string): Kind | "xls" | undefined {
  if (isDatabase(name)) return undefined;
  const end = /\.(\w+)$/.exec(name)?.[1]?.toLowerCase() ?? "";
  if (/^(csv|tsv|tab)$/.test(end)) return "csv";
  if (/^(parquet|pq)$/.test(end)) return "parquet";
  if (/^(xlsx|xlsm)$/.test(end)) return "xlsx";
  if (/^(json|ndjson|jsonl)$/.test(end)) return "json";
  if (/^(arrow|arrows|feather|ipc)$/.test(end)) return "arrow";
  return end === "xls" ? "xls" : undefined;
}

/** Whether a file is a table, or several, by its name. */
export const isTable = (name: string) => !["xls", undefined].includes(kindOf(name));

/** The data file that the script `name` makes, when that is a table: "weather.json" of
 * "weather.json.ts" (org.statewalker.scripts). */
export function madeName(name: string): string | undefined {
  const made = /^(.*[^/.][^/]*\.\w+)\.[cm]?[jt]sx?$/i.exec(name)?.[1];
  return made && isTable(made) ? made : undefined;
}

/** Whether a file is most likely data: a table, .json files aside, which are most often something
 * else. */
export function isDataFile(name: string): boolean {
  const kind = kindOf(name);
  return !!kind && kind !== "xls" && (kind !== "json" || !/\.json$/i.test(name));
}

/** The name of the file at `uri`. */
export function nameIn(uri: string): string {
  const last = uri.split("/").at(-1) ?? uri;
  try {
    return decodeURIComponent(last);
  } catch {
    return last; // a name with a bare "%"
  }
}
