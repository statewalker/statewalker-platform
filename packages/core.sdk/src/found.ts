// The text a search found, highlighted in the document it opens: what to look for comes with the
// place (`DocumentPlace.found`), and each editor or viewer marks it in its own way. Here is what
// they share: the matches in a text, the one the reader was shown, and the marks over a text drawn
// in the page. A mark is no part of the document: not of its file, its undo, nor what others see.

/** What was found in a document, for whoever shows it to mark there. */
export interface FoundText {
  /** A regular expression of what to mark, and its flags ("i", "iu"). */
  pattern: string;
  flags?: string;
  /** The words around it, as the search showed them: of several matches, the one among them is
   * gone to. */
  near?: string;
}

/** A match in a text, by its offsets. */
export interface FoundMatch {
  from: number;
  to: number;
}

/** The most matches marked in a document at once. */
const MOST = 1000;
/** The most words looked for one after another. */
const MOST_WORDS = 40;
/** The fewest and the most letters looked at on each side of a match for the words around it. */
const SIDE = { least: 40, most: 400 };

/** Where `found` is in `text`, the first ones when there are very many; nothing for a pattern that
 * is none. */
export function foundIn(text: string, { pattern, flags = "" }: FoundText): FoundMatch[] {
  let regexp: RegExp;
  try {
    regexp = new RegExp(pattern, [...new Set(`${flags}gm`)].join(""));
  } catch {
    return [];
  }
  const all: FoundMatch[] = [];
  for (const { index, 0: match } of text.matchAll(regexp)) {
    if (match) all.push({ from: index, to: index + match.length });
    if (all.length === MOST) break;
  }
  return all;
}

const listOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Where the words of `near` follow one another in `text`, whatever stands between them (a mark of
 * Markdown, a line's end): its longest part, where it was cut ("…"). */
function placeOf(text: string, near: string): FoundMatch | undefined {
  const words = near
    .split("…")
    .map(listOf)
    .reduce((longest, part) => (part.length > longest.length ? part : longest), []);
  if (!words.length) return undefined;
  const between = "[^\\p{L}\\p{N}]+";
  const found = new RegExp(words.slice(0, MOST_WORDS).join(between), "iu").exec(text);
  return found ? { from: found.index, to: found.index + found[0].length } : undefined;
}

/** Which of `matches` in `text` is the one the reader was shown: the first in the words of `near`;
 * where these are no more together, the one with the most of them around it; -1 when there are no
 * matches. */
export function nearestFound(text: string, matches: readonly FoundMatch[], near = ""): number {
  if (!near || matches.length < 2) return matches.length ? 0 : -1;
  const place = placeOf(text, near);
  const inside = place ? matches.findIndex((m) => m.to > place.from && m.from < place.to) : -1;
  if (inside >= 0) return inside;
  const words = new Set(listOf(near));
  const side = Math.min(SIDE.most, Math.max(SIDE.least, near.length));
  let [best, most] = [0, -1];
  matches.forEach(({ from, to }, i) => {
    let count = 0;
    for (const word of new Set(listOf(text.slice(Math.max(0, from - side), to + side))))
      if (words.has(word)) count++;
    if (count > most) [best, most] = [i, count];
  });
  return best;
}

/** Where `found` is in a document made of `parts` (paragraphs, cells), each match with its part, and
 * which one the reader was shown (-1: none). */
export function foundInParts(
  parts: readonly string[],
  found: FoundText,
): { matches: (FoundMatch & { part: number })[]; nearest: number } {
  const whole = parts.join("\n");
  const matches: (FoundMatch & { part: number })[] = [];
  const kept: FoundMatch[] = [];
  let part = 0;
  let start = 0;
  for (const match of foundIn(whole, found)) {
    while (match.from > start + (parts[part]?.length ?? 0))
      start += (parts[part++]?.length ?? 0) + 1;
    const end = start + (parts[part]?.length ?? 0);
    // what goes on in the next part is marked up to the end of its own
    const to = Math.min(match.to, end);
    if (to <= match.from) continue;
    kept.push(match);
    matches.push({ part, from: match.from - start, to: to - start });
  }
  return { matches, nearest: nearestFound(whole, kept, found.near) };
}

const MOVED_ON = "sw-moved-on";

/** Tells the page that the reader goes to another place by what stands beside a document: its
 * outline, its thumbnails, its page number. What was marked goes (`untilMovedOn`). */
export function movedOn(): void {
  document.dispatchEvent(new Event(MOVED_ON));
}

/** Calls `done` once, when the reader moves on from what was shown in `shown`: they press in it, write
 * in it, press Escape anywhere, or go elsewhere by what stands beside it (`movedOn`). Scrolling is not moving on. What shows one document twice (its
 * source and its preview) has the attribute `data-one-document`: a press in either is in both.
 * Returns what stops it. */
export function untilMovedOn(shown: HTMLElement, done: () => void): () => void {
  const page = shown.ownerDocument;
  const root = shown.closest<HTMLElement>("[data-one-document]") ?? shown;
  const stop = () => {
    root.removeEventListener("pointerdown", pressed, true);
    root.removeEventListener("beforeinput", over, true);
    page.removeEventListener("keydown", key, true);
    page.removeEventListener(MOVED_ON, over);
  };
  const over = () => {
    stop();
    done();
  };
  const pressed = (e: Event) => {
    const { target, offsetX, offsetY } = e as PointerEvent;
    // on a scroll bar: outside what its element shows
    const bar =
      target instanceof Element &&
      target.clientWidth > 0 &&
      (offsetX > target.clientWidth || offsetY > target.clientHeight);
    if (!bar) over();
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape") over();
  };
  root.addEventListener("pointerdown", pressed, true);
  root.addEventListener("beforeinput", over, true);
  page.addEventListener("keydown", key, true);
  page.addEventListener(MOVED_ON, over);
  return stop;
}

/** The names of the marks in the page's styles (`::highlight(sw-found)`). */
export const FOUND_HIGHLIGHT = "sw-found";
export const FOUND_NEAREST_HIGHLIGHT = "sw-found-nearest";

/** The marks of every document of the page under `name`; none in a browser that has no such marks
 * (the place is gone to all the same). */
function marksNamed(name: string): Set<AbstractRange> | undefined {
  if (typeof CSS === "undefined" || !CSS.highlights || typeof Highlight === "undefined") return;
  let marks = CSS.highlights.get(name);
  if (!marks) {
    marks = new Highlight();
    CSS.highlights.set(name, marks);
  }
  return marks as unknown as Set<AbstractRange>;
}

const BLOCK = /^(block|flex|grid|table|list-item|flow-root|table-row|table-cell|table-caption)/;
/** Whether the text in `element` is apart from the text before it. */
const apart = (element: Element) =>
  element.tagName === "BR" ||
  BLOCK.test(element.ownerDocument.defaultView?.getComputedStyle(element).display ?? "");

/** The text drawn in `within`, its blocks on lines of their own, and the range of a match in it. What
 * has the attribute `data-aside` is none of the document's text (the time beside a phrase). */
function drawnText(root: HTMLElement, within: Range | undefined) {
  const pieces: { node: Text; at: number }[] = [];
  let text = "";
  const blocks = new Map<Element, boolean>();
  const walker = root.ownerDocument.createTreeWalker(
    root,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
  );
  /** The block that holds the last piece. */
  let last: Element | undefined;
  let broken = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Element) {
      if (node.tagName === "BR") broken = true;
      continue;
    }
    if (within && !within.intersectsNode(node)) continue;
    const { data } = node as Text;
    let block = node.parentElement;
    if (!data || !block || block.closest("script, style, [hidden], [data-aside]")) continue;
    while (block && block !== root) {
      let is = blocks.get(block);
      if (is === undefined) {
        is = apart(block);
        blocks.set(block, is);
      }
      if (is) break;
      block = block.parentElement;
    }
    if (text && (broken || block !== last)) text += "\n";
    broken = false;
    last = block ?? root;
    pieces.push({ node: node as Text, at: text.length });
    text += data;
  }
  /** The piece that holds the offset `at`; with `end`, the one that it ends. */
  const pieceAt = (at: number, end: boolean) => {
    let [low, high] = [0, pieces.length - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (end ? (pieces[middle]?.at ?? 0) < at : (pieces[middle]?.at ?? 0) <= at) low = middle;
      else high = middle - 1;
    }
    return pieces[low];
  };
  const rangeOf = ({ from, to }: FoundMatch): Range | undefined => {
    const [first, final] = [pieceAt(from, false), pieceAt(to, true)];
    if (!first || !final) return undefined;
    const range = root.ownerDocument.createRange();
    range.setStart(first.node, Math.min(from - first.at, first.node.length));
    range.setEnd(final.node, Math.min(to - final.at, final.node.length));
    return range;
  };
  return { text, rangeOf };
}

/** Scrolls what holds `range` so that it is in sight, a third from the top, unless it is already. */
function show(range: Range): void {
  const view = range.startContainer.ownerDocument?.defaultView;
  for (let at = range.startContainer.parentElement; at && view; at = at.parentElement) {
    const down = at.scrollHeight > at.clientHeight + 1;
    const across = at.scrollWidth > at.clientWidth + 1;
    if (!down && !across) continue;
    const { overflowX, overflowY } = view.getComputedStyle(at);
    const [box, rect] = [at.getBoundingClientRect(), range.getBoundingClientRect()];
    if (down && /auto|scroll/.test(overflowY)) {
      const [above, under] = [rect.top - box.top, rect.bottom - box.top];
      if (above < 0 || under > at.clientHeight) at.scrollTop += above - at.clientHeight / 3;
    }
    if (across && /auto|scroll/.test(overflowX)) {
      const [before, after] = [rect.left - box.left, rect.right - box.left];
      if (before < 0 || after > at.clientWidth) at.scrollLeft += before - at.clientWidth / 3;
    }
  }
}

/** How long after it was asked for a match that is drawn only now is still gone to (ms). */
const LATE = 3000;

/** The marks over a text that is drawn in the page as elements (a preview, an editor, the pages of a
 * Word document). The elements stay as they are: the marks are the browser's (CSS Custom Highlight
 * API), and follow as the text is drawn anew. */
export class FoundMarks {
  #stop: (() => void) | undefined;

  constructor(readonly root: HTMLElement) {}

  /** Marks `found` in what is drawn of `within` (all of it without one), asked for again at each
   * drawing, and brings the match that the reader was shown in sight; until they move on. Call it
   * after the place itself was gone to. */
  show(found: FoundText | undefined, within?: () => Range | undefined): void {
    this.clear();
    if (!found) return;
    const { root } = this;
    const view = root.ownerDocument.defaultView;
    if (!view) return;
    const [all, nearest] = [marksNamed(FOUND_HIGHLIGHT), marksNamed(FOUND_NEAREST_HIGHLIGHT)];
    let made: Range[] = [];
    let frame = 0;
    let shown = false;
    const asked = Date.now();
    const unmark = () => {
      for (const range of made) {
        all?.delete(range);
        nearest?.delete(range);
      }
      made = [];
    };
    const mark = () => {
      unmark();
      if (!root.isConnected) return;
      const { text, rangeOf } = drawnText(root, within?.());
      const matches = foundIn(text, found);
      const at = nearestFound(text, matches, found.near);
      matches.forEach((match, i) => {
        const range = rangeOf(match);
        if (!range) return;
        made.push(range);
        (i === at ? nearest : all)?.add(range);
        if (i !== at || shown || Date.now() - asked > LATE) return;
        shown = true;
        show(range);
      });
    };
    const later = () => {
      view.cancelAnimationFrame(frame);
      frame = view.requestAnimationFrame(mark);
    };
    const watch = new view.MutationObserver(later);
    watch.observe(root, { childList: true, characterData: true, subtree: true });
    // the document scrolls to the place in the next frame
    frame = view.requestAnimationFrame(later);
    const moved = untilMovedOn(root, () => this.clear());
    this.#stop = () => {
      view.cancelAnimationFrame(frame);
      watch.disconnect();
      moved();
      unmark();
    };
  }

  /** Takes the marks away. */
  clear(): void {
    this.#stop?.();
    this.#stop = undefined;
  }
}

/** What is drawn from `first` up to `end`, or up to the end of `root`. */
export function rangeBetween(root: HTMLElement, first?: Element, end?: Element): Range {
  const range = root.ownerDocument.createRange();
  range.selectNodeContents(root);
  if (first) range.setStartBefore(first);
  if (end) range.setEndBefore(end);
  return range;
}
