// What is said in the recording, as the page has it: asked for again while it is being written down.

import type { ClientContext } from "@statewalker/core.sdk/client";
import { useCallback, useEffect, useState } from "react";
import { type Phrases, ReadPhrases } from "../src/api.js";

export type Said = Pick<Phrases, "state" | "share" | "phrases" | "to">;

const AGAIN = 3000;

/** Undefined until the first answer. `again`: asks at once. */
export function useSaid(page: ClientContext | undefined, uri: string, rev: string) {
  const [said, setSaid] = useState<Said>();
  const [asked, ask] = useState(0);
  useEffect(() => {
    if (!page || !uri) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let known: { text: string; phrases: Phrases["phrases"] } = { text: "", phrases: [] };
    const next = async () => {
      // nobody looks at it
      if (document.visibilityState === "hidden") return wait();
      const its = (await page
        .run(ReadPhrases.id, {
          file: uri,
          known: { text: known.text, count: known.phrases.length },
        })
        .catch(() => undefined)) as Phrases | undefined;
      if (!live) return;
      if (its) {
        known = {
          text: its.text,
          phrases: its.from ? [...known.phrases.slice(0, its.from), ...its.phrases] : its.phrases,
        };
        const { state, share, to } = its;
        setSaid({ state, share, phrases: known.phrases, ...(to ? { to } : {}) });
      }
      if (!its || its.state === "waiting" || its.state === "hearing" || its.state === "unheard")
        wait();
    };
    const wait = () => {
      timer = setTimeout(() => void next(), AGAIN);
    };
    void next();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [page, uri, rev, asked]);
  const again = useCallback(() => ask((n) => n + 1), []);
  return { said, again };
}

/** The phrase said at `time`, or the last one before it; -1 before the first. */
export function phraseAt(phrases: readonly { start: number }[], time: number): number {
  let [low, high] = [0, phrases.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((phrases[middle]?.start ?? 0) <= time + 0.05) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/** The phrase from `time` on that holds the most of the words, the first of them, within a few
 * minutes: a section the search found is about one. Else the one at `time`. */
export function phraseWith(
  phrases: readonly { start: number; text: string }[],
  time: number,
  words: readonly string[] = [],
): number {
  const from = Math.max(0, phraseAt(phrases, time + 1)); // a place is in whole seconds
  const wanted = words.map((word) => word.toLowerCase()).filter(Boolean);
  let best = { i: from, count: 0 };
  for (let i = from; i < phrases.length; i++) {
    const { start, text } = phrases[i] as { start: number; text: string };
    if (start > time + 180) break;
    const low = text.toLowerCase();
    const count = wanted.filter((word) => low.includes(word)).length;
    if (count > best.count) best = { i, count };
  }
  return best.i;
}
