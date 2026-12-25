// Search by parts of words (statewalker/statewalker-root#1098): "phone" finds "smartphones", and
// "fooBar(" what holds exactly that, on an index of three-letter pieces (@statewalker/indexer-ngram).
// It answers every place a text holds what is looked for, so a block is indexed in short pieces: a
// text made of one letter, which anyone who writes a file may choose, stays cheap to look through.

/** The fewest and the most letters looked for as a part of a word. */
const MIN_PART = 3;
const MAX_PART = 100;
/** The most parts one search looks for, and how much of its query is read. */
const MAX_PARTS = 5;
const MAX_QUERY = 1000;
/** The letters indexed in one piece. */
const PIECE = 2000;

/** `content` in pieces that each part of it is whole in one of. */
export function piecesOf(content: string): string[] {
  const pieces = [content.slice(0, PIECE)];
  for (let from = PIECE - MAX_PART; from + MAX_PART < content.length; from += PIECE - MAX_PART)
    pieces.push(content.slice(from, from + PIECE));
  return pieces;
}

/** What a query looks for in the words, the longest first; none when all its words are short. */
export function partsOf(query: string): string[] {
  const words = query
    .slice(0, MAX_QUERY)
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length <= MAX_PART)
    // the marks of a sentence, not of a word
    .map((w) => w.replace(/^["'“«]+|["'”».,;:!?]+$/g, ""))
    .filter((w) => [...w].length >= MIN_PART);
  return [...new Set(words)].sort((a, b) => b.length - a.length).slice(0, MAX_PARTS);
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
