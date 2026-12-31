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

/** The longest mask that is read, in letters; a path without a mask may be longer. */
const MAX_MASK = 500;

const partsOf = (path: string) =>
  path
    .normalize()
    .split("/")
    .filter((s) => s && s !== ".");

/** A mask's names. A folder named as it is, or with a "/" at its end: all it holds. */
function maskOf(mask: string): string[] {
  const parts = partsOf(mask);
  if (parts.length && (!/[*?]/.test(mask) || mask.endsWith("/"))) parts.push("**");
  return parts;
}

const tooLong = (mask: string) => mask.length > MAX_MASK && /[*?]/.test(mask);

const maskMatches = (mask: string, path: readonly string[]) =>
  !tooLong(mask) && partsMatch(maskOf(mask), path);

/** Whether `mask` leaves the path out: it takes the path or a folder it is in. One too long to be
 * read leaves everything out, since what it should have left out is not known. */
const leavesOut = (mask: string, path: readonly string[]) =>
  tooLong(mask) || (!!partsOf(mask).length && partsMatch([...maskOf(mask), "**"], path));

function partsMatch(parts: readonly string[], path: readonly string[]): boolean {
  if (!parts.length) return false;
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
  return (
    sources.some((s) => !s.startsWith("!") && maskMatches(s, parts)) &&
    !sources.some((s) => s.startsWith("!") && leavesOut(s.slice(1), parts))
  );
}

/** Whether a file the masks choose may be somewhere under the folder `path`: its name is then no
 * secret, and it is listed on the way there. A folder that is left out holds none. */
export function mayHold(sources: readonly string[], path: string): boolean {
  const folder = partsOf(path);
  if (sources.some((s) => s.startsWith("!") && leavesOut(s.slice(1), folder))) return false;
  return sources.some((source) => {
    if (source.startsWith("!") || tooLong(source)) return false;
    const parts = maskOf(source);
    const any = parts.indexOf("**");
    // the names before the first "**" stand each for one folder
    const fixed = any < 0 ? parts : parts.slice(0, any);
    if (any < 0 ? folder.length >= parts.length : !parts.length) return false;
    return folder.slice(0, fixed.length).every((name, i) => nameMatches(fixed[i] as string, name));
  });
}

/** Whether the masks choose the folder `path` with all that is or may come in it: one takes it whole,
 * and none may leave out something under it. */
export function holdsAll(sources: readonly string[], path: string): boolean {
  const folder = partsOf(path);
  const whole = (mask: string) =>
    !tooLong(mask) && maskOf(mask).at(-1) === "**" && partsMatch(maskOf(mask), folder);
  return (
    sources.some((s) => !s.startsWith("!") && whole(s)) &&
    !sources.some((s) => {
      if (!s.startsWith("!")) return false;
      const mask = s.slice(1);
      return leavesOut(mask, folder) || mayHold([mask], path);
    })
  );
}
