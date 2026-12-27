// What the set is searched for, made from the texts that PDF.js gives of its files: the same
// queries each time, each with the page it comes from.

import type { SetFile } from "./prepare.ts";

export const KINDS = ["text", "regexp", "similarity", "parts"] as const;
export type Kind = (typeof KINDS)[number];

export interface Query {
  text: string;
  /** Where it is right to find it: the file or a copy of it, and its page. */
  paths: string[];
  page: number;
}

/** So many files are asked for, spread over the set. */
const FILES = 60;
const WORD = /(?<![\p{L}\p{N}])[a-z]{5,14}(?![\p{L}\p{N}])/gu;

/** The pages in Latin letters, with enough words to choose from. */
const pagesOf = (file: SetFile) =>
  file.texts.flatMap((text, i) => {
    const words = text.toLowerCase().match(WORD) ?? [];
    return new Set(words).size >= 12 ? [{ page: i + 1, text, words }] : [];
  });

/** The queries of each kind for `files`; words are rare as in all of `set`. */
export function queriesFor(set: readonly SetFile[], files: readonly SetFile[]) {
  const held = new Map<string, number>();
  for (const file of set)
    for (const word of new Set(file.texts.join(" ").toLowerCase().match(WORD) ?? []))
      held.set(word, (held.get(word) ?? 0) + 1);
  const rare = (a: string, b: string) =>
    (held.get(a) ?? 0) - (held.get(b) ?? 0) || b.length - a.length || (a < b ? -1 : 1);

  const out: Record<Kind, Query[]> = { text: [], regexp: [], similarity: [], parts: [] };
  const seen = new Set<string>();
  const able = files.filter((f) => {
    // one text in several files would be found in any of them
    const text = f.texts.join("\n");
    if (seen.has(text) || !pagesOf(f).length) return false;
    seen.add(text);
    return true;
  });
  const step = Math.max(1, able.length / FILES);
  for (let i = 0; i < able.length; i += step) {
    const file = able[Math.floor(i)] as SetFile;
    const pages = pagesOf(file);
    const { page, text, words } = pages[Math.floor(i) % pages.length] as (typeof pages)[number];
    const same = file.texts.join("\n");
    const at = {
      page,
      paths: files.filter((f) => f === file || f.texts.join("\n") === same).map((f) => f.path),
    };
    const best = [...new Set(words)].sort(rare);
    out.text.push({ ...at, text: best.slice(0, 3).join(" ") });
    // what is typed in the middle of a long word
    const long = best.find((w) => w.length >= 8);
    if (long) out.parts.push({ ...at, text: long.slice(1, -1) });
    // a word by its beginning, and the one after it
    const lower = text.toLowerCase();
    const pair = best
      .map((w) => new RegExp(`(?<!\\p{L})${w}\\s+([a-z]{3,})(?!\\p{L})`, "u").exec(lower)?.[1])
      .map((next, n) => next && `\\b${best[n]?.slice(0, 4)}[a-z]+\\s+${next}\\b`)
      .find(Boolean);
    if (pair) out.regexp.push({ ...at, text: pair });
    // a passage as someone remembers it: a third of its words are gone
    const all = text.split(/\s+/).filter((w) => /\p{L}{2}/u.test(w));
    const from = Math.max(0, Math.floor(all.length / 2) - 15);
    const passage = all.slice(from, from + 30).filter((_, n) => n % 3 !== 1);
    if (passage.length >= 12) out.similarity.push({ ...at, text: passage.join(" ") });
  }
  return out;
}
