// The help's vocabulary in a search: which terms a query names, by the term or a synonym, in any
// language the help is in.

import type { Term } from "./gather.js";

/** A text's words, lower case and without accents, as the index compares them. */
export const wordsOf = (text: string): string[] =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];

/** Whether two words are one word in two forms: the same but for a short ending (file, files;
 * directory, directories). No stemmer: the help is in any language. */
function same(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  if (long === `${short}s`) return true;
  let common = 0;
  while (common < short.length && short[common] === long[common]) common++;
  return common >= Math.max(4, long.length - 3);
}

/** The terms a query names: every word of the term, or of one of its synonyms, is in it. */
export function termsIn(query: string, terms: readonly Term[]): Term[] {
  const asked = wordsOf(query);
  if (!asked.length) return [];
  const typed = asked.join(" ");
  return terms.filter((term) =>
    [term.term, ...term.synonyms].some((form) => {
      const words = wordsOf(form);
      return (
        words.length > 0 &&
        // or it is being typed
        ((typed.length > 2 && words.join(" ").startsWith(typed)) ||
          words.every((w) => asked.some((a) => same(a, w))))
      );
    }),
  );
}
