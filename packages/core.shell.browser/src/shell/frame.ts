// How the page is arranged (`Application.frame`): the workbench (menus, an icon bar, places around
// the documents), or the assistant (a column of names, one conversation in the middle, what it
// opens beside it). Chosen by the application, known before the page is drawn.

import type { Application } from "@statewalker/core.sdk";
import { useSyncExternalStore } from "react";

export type Frame = NonNullable<Application["frame"]>;

let frame: Frame = "workbench";
let greeting: string | Record<string, string> | undefined;

/** Arranges the page: once, before it is drawn. */
export function setFrame(next: Frame = "workbench", greets?: string | Record<string, string>) {
  frame = next;
  greeting = greets;
  if (next === "workbench") document.documentElement.removeAttribute("data-sw-frame");
  else document.documentElement.setAttribute("data-sw-frame", next);
}

/** How the page is arranged. */
export const pageFrame = (): Frame => frame;

/** What the application greets with on a page where nothing was said yet, in `locale`: its text of
 * that language, else its English one, else the first. */
export function pageGreeting(locale: string): string | undefined {
  if (!greeting || typeof greeting === "string") return greeting;
  const [language = ""] = locale.split("-");
  return greeting[locale] ?? greeting[language] ?? greeting.en ?? Object.values(greeting)[0];
}

/** Something that is open or not, for the parts of the page that show it. */
class Openness {
  #open: boolean;
  #listeners = new Set<() => void>();
  constructor(
    open: boolean,
    private readonly keep?: (open: boolean) => void,
  ) {
    this.#open = open;
  }
  isOpen = () => this.#open;
  set(open: boolean) {
    if (open === this.#open) return;
    this.#open = open;
    this.keep?.(open);
    for (const l of this.#listeners) l();
  }
  toggle = () => this.set(!this.#open);
  subscribe = (l: () => void) => {
    this.#listeners.add(l);
    return () => void this.#listeners.delete(l);
  };
}
export const useOpen = (of: Openness) => useSyncExternalStore(of.subscribe, of.isOpen);

const KEPT = "statewalker.column";
const kept = () => {
  try {
    return localStorage.getItem(KEPT) !== "folded";
  } catch {
    return true; // storage refused
  }
};

/** The assistant's column: open, or folded to its icons; kept in this browser. */
export const column = new Openness(kept(), (open) => {
  try {
    localStorage.setItem(KEPT, open ? "open" : "folded");
  } catch {
    // not remembered
  }
});
/** On a phone the column is a drawer over the page. */
export const columnDrawer = new Openness(false);

let chosen = "";
const hearers = new Set<() => void>();
/** The view shown in the middle of those another view lists (a chat), as the page brings one to the
 * front: its list marks it. */
export const listedInFront = {
  set(id: string) {
    if (id === chosen) return;
    chosen = id;
    for (const l of hearers) l();
  },
};
export const useListedInFront = (): string =>
  useSyncExternalStore(
    (l) => {
      hearers.add(l);
      return () => void hearers.delete(l);
    },
    () => chosen,
  );
