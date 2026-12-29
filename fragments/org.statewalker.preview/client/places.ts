// Where in the project's sources a place of the previewed page is, and the other way: read from
// the source map beside a module (the client modules', any builder's), else the file of the same
// path, which is copied as it is.

import { childUri, pathIn } from "@statewalker/core.sdk";

/** A place in a file of the project, from 1. */
export interface SourcePlace {
  uri: string;
  line: number;
  column?: number;
}

/** Reads a file of the project as text, by its URI. */
export type ReadText = (uri: string) => Promise<string | undefined>;

interface SourceMap {
  sources?: string[];
  sourceRoot?: string;
  mappings?: string;
}

/** A mapping of a source map: its line and column, and those it came from, all from 0. */
export interface Mapping {
  line: number;
  column: number;
  source: number;
  sourceLine: number;
  sourceColumn: number;
}

/** A module's map: its sources as files of the project, and its mappings. */
export interface ModuleMap {
  sources: (string | undefined)[];
  mappings: Mapping[];
}

const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The numbers of one segment of a source map's mappings (base 64, variable length). */
function numbers(segment: string): number[] {
  const out: number[] = [];
  let value = 0;
  let shift = 0;
  for (const char of segment) {
    const digit = DIGITS.indexOf(char);
    if (digit < 0) return out;
    value += (digit & 31) << shift;
    if (digit & 32) {
      shift += 5;
      continue;
    }
    out.push(value & 1 ? -(value >>> 1) : value >>> 1);
    value = 0;
    shift = 0;
  }
  return out;
}

export function mappingsOf(text: string): Mapping[] {
  const out: Mapping[] = [];
  let [source, sourceLine, sourceColumn] = [0, 0, 0];
  for (const [line, segments] of text.split(";").entries()) {
    let column = 0;
    for (const segment of segments ? segments.split(",") : []) {
      const [moved = 0, bySource, byLine = 0, byColumn = 0] = numbers(segment);
      column += moved;
      if (bySource === undefined) continue;
      source += bySource;
      sourceLine += byLine;
      sourceColumn += byColumn;
      out.push({ line, column, source, sourceLine, sourceColumn });
    }
  }
  return out;
}

/** `path` with its "." and ".." resolved; undefined when it goes above its root. */
function normalized(path: string): string | undefined {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part !== "..") out.push(part);
    else if (out.pop() === undefined) return undefined;
  }
  return out.join("/");
}

/** The project's file that the output's `path` is of: the one of the same path. */
const copied = (project: string, path: string) => childUri(project, path);

/** The map beside the output's module `path`, its sources as files of the project. */
export async function mapOf(
  read: ReadText,
  project: string,
  output: string,
  path: string,
): Promise<ModuleMap | undefined> {
  let map: SourceMap;
  try {
    const text = await read(childUri(output, `${path}.map`));
    if (!text) return undefined;
    map = JSON.parse(text) as SourceMap;
  } catch {
    return undefined; // no map, or none that holds
  }
  const at = pathIn(project, output);
  const folder = path.split("/").slice(0, -1).join("/");
  const sources = (map.sources ?? []).map((source) => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(source) || source.startsWith("/")) return undefined;
    const from = normalized(`${at}/${folder}/${map.sourceRoot ?? ""}/${source}`);
    if (!from) return undefined;
    // a map tells of files beside its module: the project's, at the same path
    return copied(project, from.startsWith(`${at}/`) ? from.slice(String(at).length + 1) : from);
  });
  return { sources, mappings: mappingsOf(map.mappings ?? "") };
}

/** The place in the project of `at` ("https://<session>/src/main.js:4:7"). */
export async function sourceOf(
  read: ReadText,
  project: string,
  output: string,
  at: string,
): Promise<SourcePlace | undefined> {
  const parts = /^(https?:\/\/.+):(\d+):(\d+)$/.exec(at);
  if (!parts?.[1]) return undefined;
  const line = Number(parts[2]);
  const column = Number(parts[3]);
  let path = decodeURIComponent(new URL(parts[1]).pathname).replace(/^\/+/, "");
  if (!path || path.endsWith("/")) path += "index.html";
  const map = await mapOf(read, project, output, path);
  if (!map) return { uri: copied(project, path), line, column };
  const on = map.mappings.filter((m) => m.line === line - 1);
  const found = on.filter((m) => m.column <= column - 1).at(-1) ?? on[0];
  const uri = found && map.sources[found.source];
  return uri ? { uri, line: found.sourceLine + 1, column: found.sourceColumn + 1 } : undefined;
}
