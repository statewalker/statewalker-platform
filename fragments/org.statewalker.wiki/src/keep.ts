// An answer as a page of a site takes it (the sites fragment's `add-page`): its citations as
// numbers, and for each the words of its section that the sentences citing it are nearest to.

import type { Answer } from "./api.js";

const CITE = /\[\[\/[^\]]+\]\]/g;

/** The answer's text with "[1]" for the first of its citations; one of none is left out. */
export function numbered({ text, citations }: Pick<Answer, "text" | "citations">): string {
  const numbers = new Map(citations.map((c, i) => [c.cite, i + 1]));
  return text
    .replace(CITE, (cite) => (numbers.has(cite) ? `[${numbers.get(cite)}]` : ""))
    .replace(/[ \t]+$/gm, "");
}

/** What the answer says before each time it cites `cite`: the sentences up to it. */
export function saidOf(text: string, cite: string): string {
  const said: string[] = [];
  for (let at = text.indexOf(cite); at >= 0; at = text.indexOf(cite, at + 1)) {
    const before = text.slice(0, at).replace(CITE, " ").trimEnd();
    said.push(
      before
        .slice(0, -1)
        .split(/(?<=[.!?])\s+|\n/)
        .at(-1) ?? "",
    );
  }
  return said.join(" ");
}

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
