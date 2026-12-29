// Where a PDF's bookmarks and links lead: a place in the document, or an address on the web.

import {
  PdfActionType,
  type PdfBookmarkObject,
  type PdfDestinationObject,
  type PdfDocumentObject,
  type PdfLinkTarget,
  PdfZoomMode,
} from "@embedpdf/models";

/** A page (from 1), and how far down it, in the page's points. */
export interface Place {
  page: number;
  y: number;
}

/** The most bookmarks an outline lists. */
export const MAX_BOOKMARKS = 5000;

function placeOf(to: PdfDestinationObject, pdf: PdfDocumentObject): Place | undefined {
  const page = pdf.pages[to.pageIndex];
  if (!page) return undefined;
  // a PDF counts from the foot of the page; 0 is what a destination without a place says
  const up = to.zoom.mode === PdfZoomMode.XYZ ? to.zoom.params.y : 0;
  const y = up > 0 ? page.size.height - up : 0;
  return { page: to.pageIndex + 1, y: Math.min(page.size.height, Math.max(0, y)) };
}

/** The place in the document `target` leads to, if it is one. */
export function targetPlace(
  target: PdfLinkTarget | undefined,
  pdf: PdfDocumentObject,
): Place | undefined {
  if (target?.type === "destination") return placeOf(target.destination, pdf);
  if (target?.type === "action" && target.action.type === PdfActionType.Goto)
    return placeOf(target.action.destination, pdf);
  return undefined;
}

/** The web or mail address `target` leads to; nothing for any other kind (`javascript:`, a file to
 * launch): a PDF is written by anyone. */
export function targetAddress(target: PdfLinkTarget | undefined): string | undefined {
  if (target?.type !== "action" || target.action.type !== PdfActionType.URI) return undefined;
  try {
    const url = new URL(target.action.uri);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export interface Bookmark {
  level: number;
  label: string;
  place: Place | undefined;
}

/** The bookmarks in the order they are read, each with its level (from 1), at most `max`. */
export function flatBookmarks(
  bookmarks: readonly PdfBookmarkObject[],
  pdf: PdfDocumentObject,
  max = MAX_BOOKMARKS,
): Bookmark[] {
  const out: Bookmark[] = [];
  // a stack, not a recursion: a crafted PDF can nest them without end
  const left = [...bookmarks].reverse().map((mark) => ({ mark, level: 1 }));
  while (left.length && out.length < max) {
    const { mark, level } = left.pop() as (typeof left)[number];
    const label = mark.title.trim();
    if (label) out.push({ level, label, place: targetPlace(mark.target, pdf) });
    for (const child of [...(mark.children ?? [])].reverse())
      left.push({ mark: child, level: level + 1 });
  }
  return out;
}

/** The last of the bookmarks before `at` (a little below it: a place gone to is not quite at the
 * top), by its place among them; -1 before the first. */
export function bookmarkAt(bookmarks: readonly Bookmark[], at: Place): number {
  let found = -1;
  let last: Place | undefined;
  bookmarks.forEach(({ place }, i) => {
    if (!place || place.page > at.page || (place.page === at.page && place.y > at.y + 24)) return;
    if (last && (place.page < last.page || (place.page === last.page && place.y < last.y))) return;
    found = i;
    last = place;
  });
  return found;
}
