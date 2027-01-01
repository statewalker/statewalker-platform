// Views in pairs, side by side (`SurfaceInfo.opposite`; the file panes): what a file list of one asks
// of the page. A file opened from a pane shows over the opposite one, whose list stays behind it as a
// tab, and the keys stay in the pane (statewalker-platform#793).

import { notifyError } from "../connection/index.js";
import { pageTabs } from "./page-tabs.js";

/** What the dock, while there is one, does for the panes; a phone shows one view at a time. */
export interface PaneDock {
  /** The file tab that covers the pane opposite `pane`, if one does. */
  cover(pane: string): string | undefined;
  /** Brings the pane opposite `pane` in front of the files that cover it; the keys stay. */
  uncover(pane: string): void;
  /** Gives the keys to what shows opposite `pane`. */
  cross(pane: string): void;
}

let dock: PaneDock | undefined;
/** The dock serves the panes from now on, until the returned function is called. */
export const servePanes = (by: PaneDock): (() => void) => {
  dock = by;
  return () => {
    if (dock === by) dock = undefined;
  };
};

/** Opens a file from the pane `pane` over the opposite one, in place of the file opened from it
 * before, or in one more tab (`newTab`). `focus`: the keys go to the file. A failure is said in a
 * notification. */
export async function openOpposite(
  pane: string,
  uri: string,
  options: { newTab?: boolean; focus?: boolean } = {},
): Promise<void> {
  try {
    await pageTabs.openFrom(pane, uri, options);
  } catch (e) {
    void notifyError(e);
  }
}

/** Closes the file that covers the pane opposite `pane`; whether there was one. */
export function closeOpposite(pane: string): boolean {
  const cover = dock?.cover(pane);
  if (cover) pageTabs.close(cover);
  return !!cover;
}

export const showOpposite = (pane: string): void => dock?.uncover(pane);
export const goOpposite = (pane: string): void => dock?.cross(pane);

/** What takes the keys in a view, the first there is. */
const TAKES = [
  '[role="tree"][tabindex="0"]',
  '[role="grid"][tabindex="0"]',
  ".cm-content",
  '[contenteditable="true"]',
  "textarea:not([disabled])",
  'input:not([type="hidden"]):not([disabled])',
  '[tabindex="0"]',
].join();

/** When the person last pressed a key or a button here. */
let acted = 0;
if (typeof document !== "undefined")
  for (const type of ["keydown", "pointerdown"])
    document.addEventListener(type, () => (acted = Date.now()), true);

/** Whether the keys, which nothing had, went to `now` by themselves since `since`: a dialog that closed
 * gave them back to where it was opened from. The view asked for still takes them from there. */
const givenBack = (at: Element | null, now: Element | null, since: number) =>
  (!at || at === document.body) && acted < since && !now?.closest('[role="dialog"]');

/** Gives the keys to the view in the panel `id` once it is drawn: to its list or its text, else to
 * the panel itself. */
export function focusIn(
  root: HTMLElement,
  id: string,
  within = 1500,
  until = Date.now() + within,
): void {
  const panel = root.querySelector<HTMLElement>(`[data-panel-id="${CSS.escape(id)}"][data-panel]`);
  const all = [...(panel?.querySelectorAll<HTMLElement>(TAKES) ?? [])];
  const best = TAKES.split(",").flatMap((one) => all.filter((e) => e.matches(one)))[0];
  if (best) {
    best.focus({ preventScroll: true });
    return;
  }
  // it may still be loading; whoever went elsewhere meanwhile stays there
  if (panel && (Date.now() >= until || document.activeElement === document.body)) {
    panel.tabIndex = -1;
    panel.focus({ preventScroll: true });
  }
  const at = document.activeElement;
  if (Date.now() < until)
    setTimeout(() => {
      const now = document.activeElement;
      if (now === at || givenBack(at, now, until - within)) focusIn(root, id, within, until);
    }, 50);
}
