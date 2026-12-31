// The texts of what a search found cut to a size the caller names: an agent pays for each word it
// reads, and a long section holds what was asked in a few of its lines. Pure functions.

/** What a cut leaves out. */
const CUT = "…";
/** The header of a table: its names and the rule under them. */
const HEADER = /^\|[^\n]*\|[ \t]*\n\|(?:\s*:?-{3,}:?\s*\|)+[ \t]*\n/;
/** The longest header kept over rows cut from a table. */
const HEADER_MAX = 400;
/** The fewest letters of a word looked for. */
const MIN_WORD = 3;
/** The most words of a query looked for, and places where they are. */
const MAX_WORDS = 32;
const MAX_PLACES = 2000;

/** `text` in small letters without their accents, each at its place. */
const folded = (text: string) =>
  text.replace(/[^\0-\x7f]|[A-Z]/g, (c) => {
    const plain = c.normalize("NFD").charAt(0).toLowerCase();
    return plain.length === c.length ? plain : c;
  });

/** The words of a query as they are looked for: without the end of a long one, which another form of
 * it has not. */
function stemsOf(query: string): string[] {
  const words = folded(query).match(/[\p{L}\p{N}]+/gu) ?? [];
  const stems = words
    .filter((w) => w.length >= MIN_WORD || /\d/.test(w))
    .map((w) => (w.length > 5 && !/\d/.test(w) ? w.slice(0, -2) : w));
  return [...new Set(stems)].slice(0, MAX_WORDS);
}

/** Where a stretch of `size` characters of `text` starts that holds most of `stems`, a long one
 * counting for more, and holds them closest together; undefined when none is there. */
function densest(text: string, stems: readonly string[], size: number): number | undefined {
  const plain = folded(text);
  const places: { at: number; stem: string }[] = [];
  for (const stem of stems)
    for (let at = plain.indexOf(stem); at >= 0; at = plain.indexOf(stem, at + stem.length)) {
      // a part of another word is not the word
      if (at > 0 && /[\p{L}\p{N}]/u.test(plain.charAt(at - 1))) continue;
      places.push({ at, stem });
      if (places.length >= MAX_PLACES) break;
    }
  places.sort((a, b) => a.at - b.at);
  const held = new Map<string, number>();
  let weight = 0;
  let best: { weight: number; from: number; to: number } | undefined;
  let first = 0;
  for (const { at, stem } of places) {
    if (!held.get(stem)) weight += stem.length;
    held.set(stem, (held.get(stem) ?? 0) + 1);
    const to = at + stem.length;
    // without what is too far, and what stands again further on
    for (let left = places[first]; left; left = places[++first]) {
      const count = (held.get(left.stem) ?? 1) - 1;
      if (to - left.at <= size && !count) break;
      held.set(left.stem, count);
      if (!count) weight -= left.stem.length;
    }
    const from = places[first]?.at ?? at;
    if (
      !best ||
      weight > best.weight ||
      (weight === best.weight && to - from < best.to - best.from)
    )
      best = { weight, from, to };
  }
  if (!best) return undefined;
  // what was found stands in the middle
  return Math.round((best.from + best.to - size) / 2);
}

/** `text` in at most about `size` characters, around the words of `query`; `near`, a part of it, is
 * where it was found. Whole lines or words, a table's rows under its header. */
export function passage(text: string, size: number, query: string, near = ""): string {
  if (text.length <= size) return text;
  const header = HEADER.exec(text)?.[0] ?? "";
  const kept = header.length <= Math.min(HEADER_MAX, size / 2) ? header : "";
  const room = size - kept.length;
  // looked for in the part that was found, and what is beside it
  const place = near ? text.indexOf(near) : -1;
  const start = Math.max(kept.length, place);
  const low = Math.max(kept.length, place < 0 ? 0 : start - room);
  const high = place < 0 ? text.length : Math.min(text.length, start + near.length + room);
  const at = densest(text.slice(low, high), stemsOf(query), room);
  let from = Math.max(
    kept.length,
    Math.min(at === undefined ? start : low + at, text.length - room),
  );
  let to = Math.min(text.length, from + room);
  if (from > kept.length) {
    // from the start of a line, or else of a word, when one is close
    const line = text.indexOf("\n", from - 1);
    const word = text.indexOf(" ", from - 1);
    if (line >= 0 && line < from + room / 8) from = line + 1;
    else if (word >= 0 && word < from + 40) from = word + 1;
  }
  if (to < text.length) {
    const line = text.lastIndexOf("\n", to);
    const word = text.lastIndexOf(" ", to);
    if (line > to - room / 8 && line > from) to = line;
    else if (word > to - 40 && word > from) to = word;
  }
  const cut = text.slice(from, to).trim();
  const before = from > kept.length ? `${CUT}${kept ? "\n" : ""}` : "";
  return `${kept}${before}${cut}${to < text.length ? CUT : ""}`;
}

/** How long each of the texts of these lengths may be, all in `size` together: the short ones whole,
 * the others all as long. */
export function shares(lengths: readonly number[], size: number): number {
  let left = size;
  const sorted = [...lengths].sort((a, b) => a - b);
  for (const [i, length] of sorted.entries()) {
    const share = left / (sorted.length - i);
    if (length > share) return Math.floor(share);
    left -= length;
  }
  return Number.POSITIVE_INFINITY;
}
