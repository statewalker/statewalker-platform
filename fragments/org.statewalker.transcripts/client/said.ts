// What is said in the recording, as the page has it: asked for again while it is being written down.

import { type ClientContext, type FoundText, foundInParts } from "@statewalker/core.sdk/client";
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

/** The phrases of the section a search found at `time`, from the first up to, and without, the last:
 * those of a few minutes. */
export function sectionAt(phrases: readonly { start: number }[], time: number): [number, number] {
  const from = Math.max(0, phraseAt(phrases, time + 1)); // a place is in whole seconds
  return [from, Math.max(from, phraseAt(phrases, time + 180) + 1)];
}

/** The phrase of that section which has what was found, the one the person was shown; else the first. */
export function phraseWith(
  phrases: readonly { start: number; text: string }[],
  time: number,
  found?: FoundText,
): number {
  const [from, to] = sectionAt(phrases, time);
  if (!found) return from;
  const { matches, nearest } = foundInParts(
    phrases.slice(from, to).map(({ text }) => text),
    found,
  );
  return from + (matches[nearest]?.part ?? 0);
}
