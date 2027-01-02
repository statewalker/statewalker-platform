// Searches that choose the files to read (statewalker/statewalker-root#1271): code tests each text by
// itself, without a model, and keeps what it found. So a changed file is tested alone, and a new search is
// tried on every file while the others are not tried again. Some of the files that nothing matches are
// read all the same, drawn by chance, and tell how much is missed.

import type { StoredSection } from "@statewalker/fragment.build/api";
import type { MeaningApi } from "@statewalker/fragment.search/api";
import { hashOf } from "@statewalker/fragment.sites/checked";
import type { Find } from "./api.js";
import { NEAR, SAMPLE } from "./definition.js";

/** The letters of a paragraph that a pattern is tried on at once: its time grows with their square. What
 * stands at the end of one stands in the next one too. */
const AT_ONCE = 2000;
const AGAIN = 300;
/** The most letters of a text that are compared by meaning. */
const MOST = 2_000_000;
/** How much is tried without letting others work, about 0.1 s for the slowest pattern: the letters of a
 * paragraph, squared, for each pattern. */
const WITHOUT_PAUSE = 4000 ** 2;

export interface Search {
  /** What it is kept by. */
  key: string;
  /** As the definition writes it. */
  shown: string;
  pattern?: RegExp;
  like?: string;
  /** How well it has to match. */
  from: number;
}

/** Without a model of meaning (`model`), none for what is `like`. */
export function searchesOf(
  { patterns = [], like = [], near = NEAR }: Find,
  model?: string,
): Search[] {
  return [
    ...patterns.map((shown) => ({
      key: `pattern ${shown}`,
      shown,
      pattern: new RegExp(shown, "i"),
      from: 1,
    })),
    ...(model === undefined
      ? []
      : like.map((shown) => ({
          key: `like ${hashOf(model)} ${shown}`,
          shown,
          like: shown,
          from: near,
        }))),
  ];
}

/** The paragraphs of a text, each on one line: a page breaks its lines anywhere. */
function* paragraphsOf(sections: readonly StoredSection[]): Generator<string> {
  for (const { markdown } of sections)
    for (const part of markdown.split(/\n[ \t\r]*\n/)) {
      const line = part.replace(/\s+/g, " ").trim();
      for (let at = 0; at < line.length; at += AT_ONCE - AGAIN) {
        yield line.slice(at, at + AT_ONCE);
        if (at + AT_ONCE >= line.length) break;
      }
    }
}

/** How well each search matches a text: 1 or 0 for a pattern, how close it is for a phrase. */
export async function scoresOf(
  searches: readonly Search[],
  sections: readonly StoredSection[],
  meaning: Pick<MeaningApi, "closest"> | undefined,
): Promise<number[]> {
  const scores = searches.map(() => 0);
  const patterns = searches.flatMap(({ pattern }, i) => (pattern ? [{ pattern, i }] : []));
  let tried = 0;
  if (patterns.length)
    for (const line of paragraphsOf(sections)) {
      for (const { pattern, i } of patterns) {
        if (scores[i]) continue;
        tried += line.length ** 2;
        if (tried >= WITHOUT_PAUSE) {
          tried = 0;
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        if (pattern.test(line)) scores[i] = 1;
      }
      if (patterns.every(({ i }) => scores[i])) break;
    }
  const likes = searches.flatMap(({ like }, i) => (like === undefined ? [] : [{ like, i }]));
  if (likes.length && meaning) {
    const text = sections
      .map((s) => s.markdown)
      .join("\n\n")
      .slice(0, MOST);
    const near = await meaning.closest(
      likes.map((l) => l.like),
      text,
    );
    likes.forEach(({ i }, k) => {
      scores[i] = near[k] ?? 0;
    });
  }
  return scores;
}

/** The texts that are read as a sample of `others`: the same ones as long as the searches are the same,
 * and others after these were corrected with what the sample had. */
export function sampleOf(
  others: readonly string[],
  searches: readonly Search[],
  { sample = SAMPLE }: Find,
): Set<string> {
  const draw = hashOf(JSON.stringify(searches.map((s) => [s.key, s.from])));
  return new Set(
    others
      .map((text) => ({ text, at: hashOf(`${draw} ${text}`) }))
      .sort((a, b) => (a.at < b.at ? -1 : 1))
      .slice(0, sample)
      .map((o) => o.text),
  );
}

/** With 95% confidence, the largest share of `all` that have something when `found` of the `read` drawn
 * from them do: with a larger one, so few would come up in less than 1 of 20 draws. */
export function atMost(found: number, read: number, all: number): number {
  if (read >= all) return all ? found / all : 0;
  if (found >= read) return 1;
  const upTo = (share: number) => {
    let sum = 0;
    // the chance of exactly k, from the one before
    let log = read * Math.log1p(-share);
    for (let k = 0; k <= found; k++) {
      sum += Math.exp(log);
      log += Math.log((read - k) / (k + 1)) + Math.log(share) - Math.log1p(-share);
    }
    return sum;
  };
  let [low, high] = [found / read, 1];
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (upTo(middle) > 0.05) low = middle;
    else high = middle;
  }
  return high;
}
