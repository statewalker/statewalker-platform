// The words that a value was copied from, as a document that is drawn is searched for them: the model
// copied them from its Markdown, whose signs are not drawn, and a row of a table is drawn in cells.

/** The fewest letters and digits of a part that is looked for. */
const LEAST = 2;
/** The most words of a part, and parts: a pattern of a whole page would be slow, and mark everything. */
const MOST = { words: 60, parts: 20 };

/** A pattern of `quote` in a drawn document: each of its lines or cells, whatever stands between two
 * words; undefined when nothing in it can be looked for. */
export function quotePattern(quote: string): { pattern: string; flags: string } | undefined {
  const parts = quote
    // the address of a link is not drawn
    .replace(/(!?\[[^\]]*\])\([^)\s]*\)/g, "$1")
    .split(/\n\s*\n|\n(?=\s*(?:[-*+>#|]|\d+[.)]\s))|(?<!\\)\|/)
    .map((part) => part.match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((words) => words.join("").length >= LEAST);
  // "4" alone: better than nothing
  const all = parts.length ? parts : [quote.match(/[\p{L}\p{N}]+/gu) ?? []].filter((w) => w.length);
  if (!all.length) return undefined;
  const patterns = all
    .sort((a, b) => b.join(" ").length - a.join(" ").length)
    .slice(0, MOST.parts)
    .map((words) => words.slice(0, MOST.words).join("[^\\p{L}\\p{N}]+"));
  return {
    pattern: `(?<![\\p{L}\\p{N}])(?:${[...new Set(patterns)].join("|")})(?![\\p{L}\\p{N}])`,
    flags: "iu",
  };
}
