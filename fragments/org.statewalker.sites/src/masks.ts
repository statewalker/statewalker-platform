// Paths and masks: `*` and `?` in a name, `**` for any number of folders, `!` first to leave
// files out. One without a mask names a file, or a folder with all it holds. Matched without
// regular expressions: a member writes them, and one with many stars must not take long.

/** Greedy matching with one step back: `is(p, i)` tells whether the pattern's element `p` takes the
 * text's `i`, `any(p)` whether it takes any number of them. */
function matches(
  pattern: number,
  text: number,
  is: (p: number, i: number) => boolean,
  any: (p: number) => boolean,
): boolean {
  let p = 0;
  let i = 0;
  let star = -1;
  let from = 0;
  while (i < text) {
    if (p < pattern && any(p)) {
      star = p++;
      from = i;
    } else if (p < pattern && is(p, i)) {
      p++;
      i++;
    } else if (star >= 0) {
      p = star + 1;
      i = ++from;
    } else return false;
  }
  while (p < pattern && any(p)) p++;
  return p === pattern;
}

const nameMatches = (mask: string, name: string) =>
  matches(
    mask.length,
    name.length,
    (p, i) => mask[p] === "?" || mask[p] === name[i],
    (p) => mask[p] === "*",
  );

/** The longest mask that is read, in letters. */
const MAX_MASK = 500;

const partsOf = (path: string) =>
  path
    .normalize()
    .split("/")
    .filter((s) => s && s !== ".");

function maskMatches(mask: string, path: readonly string[]): boolean {
  if (mask.length > MAX_MASK) return false;
  const parts = partsOf(mask);
  if (!parts.length) return false;
  // a folder named as it is, or with a "/" at its end: all it holds
  if (!/[*?]/.test(mask) || mask.endsWith("/")) parts.push("**");
  return matches(
    parts.length,
    path.length,
    (p, i) => nameMatches(parts[p] as string, path[i] as string),
    (p) => parts[p] === "**",
  );
}

/** Whether `path` is one of the sources: a mask takes it, and none leaves it out. */
export function chosen(sources: readonly string[], path: string): boolean {
  const parts = partsOf(path);
  const takes = (masks: string[]) => masks.some((m) => maskMatches(m, parts));
  return (
    takes(sources.filter((s) => !s.startsWith("!"))) &&
    !takes(sources.filter((s) => s.startsWith("!")).map((s) => s.slice(1)))
  );
}
