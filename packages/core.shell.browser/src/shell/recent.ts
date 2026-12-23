// The files last opened on this page, the last one first: what a list of files offers first. Kept
// in this browser per runtime, as its layouts are (layouts.ts): what a person opened is theirs,
// not the runtime's.

import { RUNTIME } from "../connection/index.js";

/** How many are remembered. */
const KEPT = 50;

const keyOf = (runtime: string) => `statewalker.recent:${runtime}`;

/** The file an editor's surface shows ("editor:resource://notes/a.md#system.files/text-editor");
 * undefined for any other view. */
export const fileOf = (surfaceId: string): string | undefined =>
  /^editor:(resource:\/\/[^/]+\/[^#]+)/.exec(surfaceId)?.[1];

export const opened = {
  load(runtime: string): string[] {
    try {
      const saved = JSON.parse(localStorage.getItem(keyOf(runtime)) ?? "[]");
      return Array.isArray(saved) ? saved.filter((u) => typeof u === "string") : [];
    } catch {
      return [];
    }
  },
  /** Puts `uri` first. */
  add(runtime: string, uri: string): void {
    const all = [uri, ...this.load(runtime).filter((u) => u !== uri)].slice(0, KEPT);
    try {
      localStorage.setItem(keyOf(runtime), JSON.stringify(all));
    } catch {
      // storage refused or full: it is not remembered
    }
  },
};

/** The files last opened here in this page's runtime, the last one first. */
export const recentFiles = (): string[] => opened.load(RUNTIME);
