// The keys of a person who works with the keyboard, when what had them goes: a button that its own
// press took away or disabled, a tab that closed. They go to the field the button belonged to, to what
// stands at its place now, or back to where they were before; never to nothing, where the next Tab
// begins at the top of the page (statewalker-platform#1161).

import { isEditor } from "@statewalker/system.workbench/api";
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
  [...root.querySelectorAll<HTMLElement>(TABBED)].filter(
    // (an editor's text has the index -1, and Tab goes to it)
    (e) => (e.tabIndex >= 0 || e.matches('[contenteditable="true"]:not([tabindex])')) && visible(e),
  );
const lost = () => {
  const now = document.activeElement;
  return !now || now === document.body;
};

interface Place {
  element: HTMLElement;
  panel: Element | null;
  /** Where it stood among what Tab goes to in its panel. */
  index: number;
  /** What it said. */
  name: string;
}

const nameOf = (e: Element) => e.getAttribute("aria-label") ?? e.textContent ?? "";

/** What takes the keys that `from` lost: undefined when nothing here can. */
function heir(
  { element, panel, index, name }: Place,
  before: readonly Place[],
): HTMLElement | undefined {
  if (panel?.isConnected && visible(panel)) {
    const all = tabbed(panel);
    // a button that can't be pressed any more (Add, its field empty again), perhaps drawn anew
    const stands = element.isConnected
      ? element
      : name && [...panel.querySelectorAll("button:disabled")].find((e) => nameOf(e) === name);
    if (stands) {
      const field = all.findLast(
        (e) =>
          e.matches(TEXT) && e.compareDocumentPosition(stands) & Node.DOCUMENT_POSITION_FOLLOWING,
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
      { element, panel, index: Math.max(index, 0), name: nameOf(element) },
    ].slice(-REMEMBERED);
  };
  const give = () => {
    timer = undefined;
    const last = places.at(-1);
    if (!byKeys || !last || !lost()) return;
    // moved in its list, as what is done is: it lost them on the way
    if (takes(last.element)) return last.element.focus({ preventScroll: true });
    const front = [...document.querySelectorAll<HTMLElement>(`.dv-active-group ${PANEL}`)].find(
      visible,
    )?.dataset.panelId;
    // a file closed: the one that comes to the front has them, wherever it was opened from; any
    // other view (the help, asked for while writing) gives them back
    const closed =
      !last.panel?.isConnected && isEditor(last.panel?.getAttribute("data-panel") ?? "");
    if (closed && front) return focusIn(document.body, front);
    const to = heir(last, places.slice(0, -1));
    if (to) return to.focus({ preventScroll: true });
    // what came to the front never had them
    if (front) focusIn(document.body, front);
  };
  const watcher = new MutationObserver((changes) => {
    const last = places.at(-1);
    const moved = () =>
      lost() &&
      changes.some((c) => [...c.removedNodes].some((n) => last && n.contains(last.element)));
    // (a browser takes them from a disabled button only when it draws next: `give` asks if they are)
    if (timer !== undefined || !byKeys || !last || (takes(last.element) && !moved())) return;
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
