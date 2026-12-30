// Where in the project's sources a place of a test file's bundle is, by its source map.

const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The numbers of one segment of a source map's mappings (base 64, variable length). */
function numbers(segment: string): number[] {
  const out: number[] = [];
  let value = 0;
  let shift = 0;
  for (const char of segment) {
    const digit = DIGITS.indexOf(char);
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

export interface Place {
  path: string;
  line: number;
  column: number;
}
interface Mapping extends Omit<Place, "path"> {
  from: number;
  path: string | undefined;
}

/** Finds the source of a line and column of the bundle, all from 1. */
export function placesOf(map: { sources: (string | undefined)[]; mappings: string }) {
  const lines: Mapping[][] = [];
  let [source, line, column] = [0, 0, 0];
  for (const text of map.mappings.split(";")) {
    let from = 0;
    const on: Mapping[] = [];
    for (const segment of text ? text.split(",") : []) {
      const [moved = 0, bySource, byLine = 0, byColumn = 0] = numbers(segment);
      from += moved;
      if (bySource === undefined) continue;
      source += bySource;
      line += byLine;
      column += byColumn;
      on.push({ from, path: map.sources[source], line: line + 1, column: column + 1 });
    }
    lines.push(on);
  }
  return (atLine: number, atColumn: number): Place | undefined => {
    const on = lines[atLine - 1] ?? [];
    const found = on.filter((m) => m.from <= atColumn - 1).at(-1) ?? on[0];
    return found?.path ? { path: found.path, line: found.line, column: found.column } : undefined;
  };
}

/** The places of the bundle that `stack` names, in its order. `start` is a stack of the bundle's
 * first line: a host may put lines of its own before it. */
export function framesOf(stack: string, start = ""): { line: number; column: number }[] {
  const frames = (text: string) =>
    [...text.matchAll(/\btest\.js:(\d+):(\d+)/g)].map((m) => ({
      line: Number(m[1]),
      column: Number(m[2]),
    }));
  const before = (frames(start)[0]?.line ?? 1) - 1;
  return frames(stack).map(({ line, column }) => ({ line: line - before, column }));
}
