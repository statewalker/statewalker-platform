// Where the code of a page and of its modules comes from (statewalker/statewalker-root#1160), as
// source maps: a debugger, the preview's console and its breakpoints read them.

import { decode, encode, type SourceMapSegment } from "@jridgewell/sourcemap-codec";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

const mapOf = (path: string, source: string, lines: SourceMapSegment[][]) =>
  JSON.stringify({
    version: 3,
    // beside it, as the output has the paths of the project
    sources: [nameOf(path)],
    sourcesContent: [source],
    names: [],
    mappings: encode(lines),
  });

/** `code`, naming its map: the file beside it, `out`.map. */
const naming = (out: string, code: string) =>
  `${code}${code.endsWith("\n") ? "" : "\n"}//# sourceMappingURL=${encodeURIComponent(nameOf(out))}.map\n`;

/** Code and its map, to be written at a path and beside it. */
export interface Mapped {
  code: string;
  map: string;
}

/** A module whose every line is at the line of its source it was at. */
export const mappedModule = (out: string, path: string, source: string, code: string): Mapped => ({
  code: naming(out, code),
  map: mapOf(
    path,
    source,
    code.split("\n").map((_, i): SourceMapSegment[] => [[0, 0, i, 0]]),
  ),
});

/** A script put together from pieces, some of them the code of a cell. */
export function newScript() {
  let code = "";
  const lines: SourceMapSegment[][] = [];
  return {
    /** Adds lines of our own. */
    add(text: string) {
      code += `${text}\n`;
      for (const _ of text.split("\n")) lines.push([]);
    },
    /** Adds a cell's code, from its own line on; `mappings`: to its source, whose first line is
     * line `line` of the file. */
    addCell(text: string, mappings: string | undefined, line: number | undefined) {
      code += `${text}\n`;
      const own = mappings && line !== undefined ? decode(mappings) : [];
      for (const i of text.split("\n").keys())
        lines.push(
          (own[i] ?? []).flatMap((s): SourceMapSegment[] =>
            s.length === 1 ? [] : [[s[0], 0, s[2] + (line ?? 1) - 1, s[3]]],
          ),
        );
    },
    /** The script at `out`, of the file `path`. */
    done: (out: string, path: string, source: string): Mapped => ({
      code: naming(out, code),
      map: mapOf(path, source, lines),
    }),
  };
}
