// A module's source map. The transform keeps every line where it was (types are blanked, imports
// rewritten in place), so a map of lines is exact: the first column of each line of the module is
// the first of the same line of its source. Enough for a debugger's breakpoints and steps, and for
// the place of an error.

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The map of `code`, made from `source`, the file `path` (`named`: from the module's folder, when it
 * is not beside it); undefined when their lines differ. */
export function sourceMap(
  path: string,
  source: string,
  code: string,
  named = nameOf(path),
): string | undefined {
  const lines = code.split("\n").length;
  if (source.split("\n").length !== lines) return undefined;
  return JSON.stringify({
    version: 3,
    sources: [named],
    sourcesContent: [source],
    names: [],
    // "AAAA": column 0 is source 0, line 0, column 0; "AACA": the same, one source line further
    mappings: ["AAAA", ...Array(lines - 1).fill("AACA")].join(";"),
  });
}

/** `code`, naming its map: the file beside it. */
export const withMap = (out: string, code: string): string =>
  `${code}${code.endsWith("\n") ? "" : "\n"}//# sourceMappingURL=${encodeURIComponent(nameOf(out))}.map\n`;
