// The keys of a person who works with the keyboard, when what had them goes: a button that its own
// press took away or disabled, a tab that closed. They go to the field the button belonged to, to what
// stands at its place now, or back to where they were before; never to nothing, where the next Tab
// begins at the top of the page (statewalker-platform#1161).

import { focusIn } from "./panes.js";

const TABBED = [
  "a[href]",
  "button:enabled",
  'input:enabled:not([type="hidden"])',
  "textarea:enabled",
  "select:enabled",
  '[contenteditable="true"]',
  '[tabindex="0"]',
].join();
const TEXT = 'textarea, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"])';
const PANEL = "[data-panel][data-panel-id]";

/** How long whoever took it away may say where the keys go (ms). */
const WAITS = 200;
/** How many places the keys were at are remembered. */
const REMEMBERED = 20;

export const visible = (e: Element) => e.checkVisibility?.({ visibilityProperty: true }) ?? true;
export const takes = (e: Element) => e.isConnected && !e.matches(":disabled") && visible(e);
export const tabbed = (root: Element) =>
  [...root.querySelectorAll<HTMLElement>(TABBED)].filter((e) => e.tabIndex >= 0 && visible(e));
const lost = () => {
  const now = document.activeElement;
  return !now || now === document.body;
};

interface Place {
  element: HTMLElement;
  panel: Element | null;
  /** Where it stood among what Tab goes to in its panel. */
  index: number;
}

/** What takes the keys that `from` lost: undefined when nothing here can. */
function heir({ element, panel, index }: Place, before: readonly Place[]): HTMLElement | undefined {
  if (panel?.isConnected && visible(panel)) {
    const all = tabbed(panel);
    // a button that can't be pressed any more (Add, its field empty again)
    if (element.isConnected) {
      const field = all.findLast(
        (e) =>
          e.matches(TEXT) && e.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      if (field) return field;
    }
    const next = all[Math.min(index, all.length - 1)];
    if (next) return next;
  }
  return before.findLast((p) => takes(p.element))?.element;
}

/** Keeps them from now on, until the returned function is called. */
export function keepKeys(): () => void {
  let places: Place[] = [];
  let byKeys = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onKey = () => (byKeys = true);
  const onPointer = () => (byKeys = false);
  const onFocus = (e: FocusEvent) => {
    const element = e.target;
    if (!(element instanceof HTMLElement) || element === document.body) return;
    const panel = element.closest(PANEL);
    const index = panel ? tabbed(panel).indexOf(element) : 0;
    places = [
      ...places.filter((p) => p.element !== element && p.element.isConnected),
      { element, panel, index: Math.max(index, 0) },
    ].slice(-REMEMBERED);
  };
  const give = () => {
    timer = undefined;
    const last = places.at(-1);
    if (!byKeys || !last || !lost() || takes(last.element)) return;
    const to = heir(last, places.slice(0, -1));
    if (to) return to.focus({ preventScroll: true });
    // a tab closed, and what came to the front never had them
    const front = document.querySelector<HTMLElement>(`.dv-active-group ${PANEL}`);
    if (front?.dataset.panelId) focusIn(document.body, front.dataset.panelId);
  };
  const watcher = new MutationObserver(() => {
    const last = places.at(-1);
    if (timer !== undefined || !byKeys || !last || !lost() || takes(last.element)) return;
    timer = setTimeout(give, WAITS);
  });
  watcher.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["disabled"],
  });
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("pointerdown", onPointer, true);
  document.addEventListener("focusin", onFocus, true);
  return () => {
    clearTimeout(timer);
    watcher.disconnect();
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointerdown", onPointer, true);
    document.removeEventListener("focusin", onFocus, true);
  };
}
