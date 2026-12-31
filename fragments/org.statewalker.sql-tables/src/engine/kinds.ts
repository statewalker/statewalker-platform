// The kinds of files that are tables, by their names.

export type Kind = "csv" | "parquet" | "xlsx";

/** The kind of a file; undefined for one that is no table, "xls" for Excel's old format. */
export function kindOf(name: string): Kind | "xls" | undefined {
  const end = /\.(\w+)$/.exec(name)?.[1]?.toLowerCase() ?? "";
  if (/^(csv|tsv|tab)$/.test(end)) return "csv";
  if (/^(parquet|pq)$/.test(end)) return "parquet";
  if (/^(xlsx|xlsm)$/.test(end)) return "xlsx";
  return end === "xls" ? "xls" : undefined;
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
