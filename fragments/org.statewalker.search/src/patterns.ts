// The regular expressions a caller may search the commands and the files with. Whoever may call the search chooses
// the pattern, and the runtime waits while it runs: only those that can't take long are taken. With
// no group, and at most one repetition, each place of a short text is tried a few times at most.

import type { StoredSection } from "@statewalker/fragment.build/api";
import { unfenced } from "./blocks.js";

/** The longest pattern taken. */
const MAX_PATTERN = 200;

/** Why `pattern` is not taken, in English; undefined when it is. */
export function refusedPattern(pattern: string): string | undefined {
  if (pattern.length > MAX_PATTERN) return `it is longer than ${MAX_PATTERN} characters`;
  if (/\\[pPk]/.test(pattern)) return "\\p and \\k are not taken";
  try {
    new RegExp(pattern);
  } catch {
    return "it is not a regular expression";
  }
  // without what is escaped and the classes, which each stand for one character
  const bare = pattern.replace(/\\./g, "x").replace(/\[[^\]]*\]/g, "x");
  if (/[()]/.test(bare)) return "it has a group: write the choices apart, as in move|copy";
  if ((bare.match(/[*+{]/g) ?? []).length > 1 || (bare.match(/\?/g) ?? []).length > 3)
    return "it repeats too much: one of * + {} at most";
  return undefined;
}

/** The fewest letters the index of parts of words is asked for. */
const MIN_WORD = 3;

/** Words of which each text that `pattern` matches holds one, whatever the case, at least as a part
 * of others; undefined when there is no telling. Only plain letters, digits and "_": the index
 * holds a text without the marks of its heading. `pattern` is one that `refusedPattern` takes. */
export function wordsIn(pattern: string): string[] | undefined {
  const words: string[] = [];
  let runs: string[] = [""];
  const close = () => {
    const longest = runs.reduce((a, b) => (b.length > a.length ? b : a));
    runs = [""];
    if (longest.length < MIN_WORD) return false;
    words.push(longest);
    return true;
  };
  for (const [token] of pattern.matchAll(
    /\\c[A-Za-z]|\\x[\da-fA-F]{2}|\\u[\da-fA-F]{4}|\\\d+|\\.|\[(?:\\.|[^\]\\])*\]|\{\d+(?:,\d*)?\}|[\s\S]/g,
  )) {
    const last = runs.length - 1;
    if (token === "|") {
      if (!close()) return undefined;
    } else if (/^\w$/.test(token)) runs[last] += token;
    else {
      // what may be there any number of times, or not at all
      if (/^[*?{]/.test(token)) runs[last] = (runs[last] as string).slice(0, -1);
      runs.push("");
    }
  }
  return close() ? words : undefined;
}

/** The longest part of a line looked at, and the longest answered of it. */
const LINE_READ = 4000;
const LINE_SHOWN = 300;

/** How much is looked at without a pause: about 0.1 s for the slowest pattern. The time a pattern
 * takes on a line grows with the square of its length. */
const WITHOUT_PAUSE = LINE_READ ** 2;

/** The lines of a file's sections that `pattern` matches, with their numbers in the file when it
 * has any; `undefined` where the caller should let others work, and may stop. */
export function* linesOf(
  sections: StoredSection[],
  pattern: RegExp,
): Generator<{ section: StoredSection; line?: number; text: string } | undefined> {
  let looked = 0;
  for (const section of sections) {
    const { key, markdown, place } = section;
    for (const [i, whole] of unfenced(key, markdown).split("\n").entries()) {
      const line = whole.slice(0, LINE_READ);
      looked += line.length ** 2;
      if (looked >= WITHOUT_PAUSE) {
        looked = 0;
        yield undefined;
      }
      const at = line.search(pattern);
      if (at < 0) continue;
      const from = whole.length > LINE_SHOWN ? Math.max(0, at - LINE_SHOWN / 3) : 0;
      const text = whole.slice(from, from + LINE_SHOWN).trimEnd();
      const { startLine } = place;
      yield { section, ...(startLine === undefined ? {} : { line: startLine + i }), text };
    }
  }
}
