// Scripts that make a data file (statewalker/statewalker-root#1162): `data/weather.json.ts` makes
// `data/weather.json`. What it returns is kept as a blob of the project's data, never written among
// the sources, and answers the pages that read the file. Which file, and of what type, its name says.

/** The types of the data that a script's name may promise, by extension. */
const TYPES: Record<string, string> = {
  json: "application/json",
  geojson: "application/geo+json",
  topojson: "application/json",
  jsonl: "application/x-ndjson",
  ndjson: "application/x-ndjson",
  csv: "text/csv; charset=utf-8",
  tsv: "text/tab-separated-values; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  xml: "application/xml",
  yaml: "application/yaml",
  yml: "application/yaml",
  ics: "text/calendar; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  pdf: "application/pdf",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  mp4: "video/mp4",
  webm: "video/webm",
  zip: "application/zip",
  parquet: "application/vnd.apache.parquet",
  arrow: "application/vnd.apache.arrow.file",
  sqlite: "application/vnd.sqlite3",
  db: "application/vnd.sqlite3",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  bin: "application/octet-stream",
};

/** The data file that the script `path` makes, by its name; undefined for any other script. */
export function madeBy(path: string): string | undefined {
  const made = /^(.*[^/.][^/]*\.([a-z0-9]+))\.[cm]?[jt]sx?$/i.exec(path);
  return made?.[2] && Object.hasOwn(TYPES, made[2].toLowerCase()) ? made[1] : undefined;
}

export const typeOf = (path: string): string =>
  TYPES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()] ?? "application/octet-stream";

/** Whether the script `path` is a DataAction, by its name: `add-cost.action.ts` is what a form of a
 * page may run, to change data that the loaders above make (statewalker/statewalker-root#1253). */
export const isAction = (path: string): boolean => /(^|\/)[^/]+\.action\.[cm]?[jt]sx?$/i.test(path);

/** The key of the blob that holds the data file `path`. */
export const madeKey = (path: string): string => `made/${path}`;

/** What is kept of a data file beside its bytes. */
export interface Made {
  /** When the script that made it started (ms), how many bytes it is, and the code that made it. */
  at?: number;
  bytes?: number;
  code?: string;
  /** The project's files that run read, and the folders it listed (with "/" at their end). */
  reads?: string[];
  /** Those it wrote itself, which make nothing of it old. */
  writes?: string[];
  /** Whether that run asked neither what the project keeps nor a source: no action makes it old. */
  apart?: boolean;
  /** Since when one of them is another one (ms): the data is made again when it is asked for. */
  stale?: number;
  /** When somebody else than the project's scripts changed one of them last (ms): the pages that show
   * the data load it again. */
  moved?: number;
  /** The last run since, which failed: the data is the one before it. `who`: it failed for that one
   * alone (ai-limits.ts), so another has it made again. */
  failed?: {
    at: number;
    code: string;
    message: string;
    path?: string;
    line?: number;
    who?: string;
  };
}

/** Whether one of `paths`, files of the project that changed, is among what a run read. */
export const readsOne = (reads: Iterable<string>, paths: readonly string[]): boolean => {
  const of = new Set(reads);
  return paths.some(
    (path) => of.has(path) || of.has(path.slice(0, path.lastIndexOf("/") + 1) || "/"),
  );
};

/** A script that did not make its data file, for the Problems view. */
export interface MadeProblem {
  file: string;
  message: string;
  path?: string;
  line?: number;
}

/** Why a script's data is not used: `other`, first by name, makes it too. */
export const usedFirst = (other: string, made: string): string =>
  `${other} makes ${made} too: that one is used`;

/** The scripts whose data file another one makes, or is a file of the project: the first by name
 * makes it, and a file of the project goes before both. */
export async function clashes(
  scripts: readonly string[],
  exists: (path: string) => Promise<boolean>,
): Promise<{ path: string; message: string }[]> {
  const by = new Map<string, string>();
  const found: { path: string; message: string }[] = [];
  for (const path of scripts) {
    const made = madeBy(path);
    if (!made) continue;
    const other = by.get(made);
    if (other) found.push({ path, message: usedFirst(other, made) });
    else by.set(made, path);
    if (await exists(made))
      found.push({
        path,
        message: `${made} is a file of the project: it is used, not this script`,
      });
  }
  return found;
}
