// The words of a section that what is said of it rests on: what an answer shows of its sources.

const LONG = 300;
const wordsOf = (text: string) =>
  new Set(
    (
      text
        .normalize("NFKC")
        .toLowerCase()
        .match(/[\p{L}\p{N}]{3,}/gu) ?? []
    ).map((w) => w.slice(0, 6)),
  );

/** The sentence or line of a section that shares the most words with what is said of it; its first
 * one when none does. Its exact words, no longer than a citation shows. */
export function nearest(section: string, said: string): string {
  const parts = section
    .split(/(?<=[.!?])\s+|\n+/)
    .map((part) => part.trim())
    .filter((part) => /[\p{L}\p{N}]/u.test(part));
  const wanted = wordsOf(said);
  let best = parts[0] ?? "";
  let most = 0;
  for (const part of parts) {
    const shared = [...wordsOf(part)].filter((w) => wanted.has(w)).length;
    if (shared > most) [best, most] = [part, shared];
  }
  if (best.length <= LONG) return best;
  const cut = best.slice(0, LONG);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), LONG / 2));
}
