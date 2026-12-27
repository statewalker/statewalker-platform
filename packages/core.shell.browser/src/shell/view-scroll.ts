// Where everything in a view is scrolled, kept by the page for every view, with no work from its
// fragment (statewalker-platform#746). Two things lose it:
//   - a tab goes behind another, or a panel is docked elsewhere: DockView takes the panel's element
//     out of the document, which puts every scroller in it back at its start. The elements are the
//     same ones when the panel shows again, so each is put back where it was;
//   - the view is drawn anew (Back, a phone's tab, a page loaded again): the scrollers are others,
//     found by their place in the view, and scrolled once their content, which may come late (a
//     PDF's pages), is long enough.

import { type RefObject, useEffect } from "react";
import { type ViewStates, viewStates } from "./view-states.js";

/** The part of a view's state that is its scroll. */
export const SCROLL = "scroll";

/** Where a scroller is: from the top, from the start; how wide it is and how long its content, as a
 * narrower page draws the same shorter or longer; and whether that was its end, where it stays as
 * more comes (a chat). */
type Place = readonly [top: number, left: number, width: number, length: number, end?: 1];

/** How long a view drawn anew is waited for to be long enough. */
const COMES = 5000;
/** For how many frames in a row it is where it was before it is left there: its content, measured
 * late, may still move it. */
const STEADY = 10;
/** Set on a scroller (`data-keeps-scroll`) whose component finds its own place in a view drawn anew,
 * by a line or a page rather than by pixels. */
const KEEPS = "data-keeps-scroll";
/** The most scrollers kept of a view. */
const MOST = 20;

const isPlace = (v: unknown): v is Place =>
  Array.isArray(v) && v.length >= 4 && v.every((n) => typeof n === "number");

const placeOf = (e: Element): Place => {
  const top = Math.round(e.scrollTop);
  const place = [top, Math.round(e.scrollLeft), e.clientWidth, e.scrollHeight] as const;
  return top > 0 && e.scrollHeight - e.clientHeight - top <= 2 ? [...place, 1] : place;
};
const isStart = ([top, left]: Place) => top === 0 && left === 0;

/** An element's place in `root`: the indexes of its ancestors among their siblings, and its own. */
function pathOf(root: Element, element: Element): string | undefined {
  const path: number[] = [];
  let at: Element = element;
  while (at !== root) {
    const parent = at.parentElement;
    if (!parent) return undefined;
    path.unshift([...parent.children].indexOf(at));
    at = parent;
  }
  return path.join("/");
}

function elementAt(root: Element, path: string): Element | undefined {
  let at: Element | undefined = root;
  if (path) for (const i of path.split("/")) at = at?.children[Number(i)];
  return at;
}

/** Scrolls `element` to `place`; whether it is there: its content may not be long enough yet. */
function scrollTo(element: Element, [at, left, width, length, end]: Place): boolean {
  const room = element.scrollHeight - element.clientHeight;
  // on a page of another width, as far down in what is drawn there
  const top = element.clientWidth === width ? at : Math.round((at * element.scrollHeight) / length);
  // at once, whatever its style says of smooth scrolling
  element.scrollTo({ top: end ? Math.max(top, room) : top, left, behavior: "instant" });
  return room > 0 && room >= top - 2;
}

/** Keeps where what is in `root` is scrolled, as the state of `view`, and scrolls it there again.
 * Returns what puts it back after `root` was moved in the document, and what stops. */
export function keepScroll(
  root: HTMLElement,
  view: string,
  states: ViewStates = viewStates,
): { again(): void; stop(): void } {
  const places = new Map<Element, Place>();
  /** Those of a view drawn anew that are not there yet, by path. */
  const coming = new Map<string, Place>();
  const kept = states.get(view, SCROLL);
  for (const [path, place] of Object.entries((kept ?? {}) as object))
    if (isPlace(place) && !isStart(place)) coming.set(path, place);
  let frame = 0;
  const until = Date.now() + COMES;
  /** The person goes elsewhere, or the page does for them (a link to a place of the document). */
  const leave = () => {
    cancelAnimationFrame(frame);
    coming.clear();
  };
  const steady = new Map<string, number>();
  const come = () => {
    for (const [path, place] of coming) {
      const element = elementAt(root, path);
      if (!element || !root.clientHeight) continue;
      const before = element.scrollTop;
      if (!scrollTo(element, place)) continue;
      places.set(element, place);
      const frames = element.scrollTop === before ? (steady.get(path) ?? 0) + 1 : 0;
      steady.set(path, frames);
      if (frames >= STEADY) coming.delete(path);
    }
    if (coming.size && Date.now() < until) frame = requestAnimationFrame(come);
    else coming.clear();
  };

  let shown = root.clientHeight > 0;
  const again = () => {
    if (!root.clientHeight) return;
    shown = true;
    for (const [element, place] of places) {
      if (!root.contains(element)) places.delete(element);
      else if (element.scrollTop !== place[0] || element.scrollLeft !== place[1])
        scrollTo(element, place);
    }
  };
  const save = () => {
    const all: Record<string, Place> = Object.fromEntries(coming);
    for (const [element, place] of [...places].slice(-MOST)) {
      if (element.hasAttribute(KEEPS)) continue;
      const path = root.contains(element) ? pathOf(root, element) : undefined;
      if (path !== undefined && !isStart(place)) all[path] = place;
    }
    states.set(view, SCROLL, Object.keys(all).length ? all : undefined);
  };
  const scrolled = (e: Event) => {
    const element = e.target;
    // out of the document, or hidden, everything is at its start: that is no scroll
    if (!shown || !root.clientHeight || !(element instanceof Element)) return;
    // on its way to where it was
    if (coming.size && coming.has(pathOf(root, element) ?? "?")) return;
    places.delete(element); // the last scrolled is the last in the map
    places.set(element, placeOf(element));
    save();
  };
  // told before the page is painted: a panel that shows again never shows its start
  const size = new ResizeObserver(() => {
    const shows = root.clientHeight > 0;
    if (shows === shown) return;
    if (shows) again();
    else {
      shown = false;
      states.tell(view);
    }
  });
  size.observe(root);
  root.addEventListener("scroll", scrolled, { capture: true, passive: true });
  const acts = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
  for (const act of acts) root.addEventListener(act, leave, { capture: true, passive: true });
  // the view lost the focus: what it holds is stored at once
  const left = (e: FocusEvent) => {
    if (!(e.relatedTarget instanceof Node && root.contains(e.relatedTarget))) states.tell(view);
  };
  root.addEventListener("focusout", left);
  const off = states.onGoing(view, leave);
  if (coming.size) come();
  return {
    again,
    stop() {
      off();
      cancelAnimationFrame(frame);
      size.disconnect();
      root.removeEventListener("scroll", scrolled, { capture: true });
      for (const act of acts) root.removeEventListener(act, leave, { capture: true });
      root.removeEventListener("focusout", left);
      states.tell(view);
    },
  };
}

/** `keepScroll` of what `root` holds, a panel's element, while it shows `view`. `moves` hears each
 * time the element was moved in the document. */
export function useKeptScroll(
  root: RefObject<HTMLElement | null>,
  view: string,
  moves?: (moved: () => void) => () => void,
): void {
  useEffect(() => {
    if (!root.current || !view) return;
    const { again, stop } = keepScroll(root.current, view);
    const off = moves?.(again);
    return () => {
      off?.();
      stop();
    };
  }, [root, view, moves]);
}
