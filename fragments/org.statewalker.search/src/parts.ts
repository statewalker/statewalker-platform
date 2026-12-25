// Search by parts of words (statewalker/statewalker-root#1098): "phone" finds "smartphones", and
// "fooBar(" what holds exactly that, on an index of three-letter pieces (@statewalker/indexer-ngram).
// It tells every place where a text matches, and anyone who writes a file chooses its text: what is
// asked of it matches a block once, however often the block holds what is looked for.

/** The fewest and the most letters looked for as a part of a word. */
const MIN_PART = 3;
const MAX_PART = 40;
/** The most parts one search looks for, and how much of its query is read. */
const MAX_PARTS = 5;
const MAX_QUERY = 1000;

/** What a query looks for in the words, the longest first; none when all its words are short. */
export function partsOf(query: string): string[] {
  const words = query
    .slice(0, MAX_QUERY)
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length <= MAX_PART)
    // the marks of a sentence, not of a word
    .map((w) => w.replace(/^["'“«]+|["'”».,;:!?]+$/g, ""))
    .filter((w) => [...w].length >= MIN_PART)
    .sort((a, b) => b.length - a.length);
  // a part of another one is found with it
  return words
    .filter((w, i) => !words.slice(0, i).some((longer) => longer.includes(w)))
    .slice(0, MAX_PARTS);
}

/** What matches, once, a text that holds each of `parts`: from its start to the first place of the
 * first of them, by which the index is searched. */
export function patternOf([first = "", ...others]: string[]): string {
  const upTo = (part: string) => `[\\s\\S]*?${part.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}`;
  return `^${others.map((part) => `(?=${upTo(part)})`).join("")}${upTo(first)}`;
}

/** The words of `text` around `part`; undefined where it isn't there as such. */
export function around(text: string, part: string): string | undefined {
  const at = text.toLowerCase().indexOf(part);
  if (at < 0) return undefined;
  const from = Math.max(0, at - 80);
  const to = Math.min(text.length, at + part.length + 120);
  let cut = text.slice(from, to);
  if (from > 0) cut = `…${cut.replace(/^\S{0,40}\s/, "")}`;
  if (to < text.length) cut = `${cut.slice(0, -40)}${cut.slice(-40).replace(/\s\S*$/, "")}…`;
  return cut;
}
