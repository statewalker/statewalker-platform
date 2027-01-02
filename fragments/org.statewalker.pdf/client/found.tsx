// What a search found on a page of a PDF: its words found again in the page's own text, and boxes
// over them, drawn by this page alone. A scanned page with no text has none: it is shown, unmarked.

import { useDocumentState } from "@embedpdf/core/react";
import type { PdfDocumentObject, PdfPageGeometry } from "@embedpdf/models";
import {
  type FoundMatch,
  type FoundText,
  foundIn,
  nearestFound,
  untilMovedOn,
} from "@statewalker/core.sdk/client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Engine } from "./engine.js";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface FoundOnPage {
  /** From 1. */
  page: number;
  /** The boxes of each match: one for each line it is on. */
  matches: Box[][];
  /** The match the reader was shown. */
  nearest: number;
}

/** The boxes of a match, a line each, from those of its letters. */
export function boxesOf({ runs }: PdfPageGeometry, { from, to }: FoundMatch): Box[] {
  const boxes: Box[] = [];
  for (const { charStart, glyphs } of runs) {
    if (charStart >= to || charStart + glyphs.length <= from) continue;
    for (const { x, y, width, height } of glyphs.slice(
      Math.max(0, from - charStart),
      to - charStart,
    )) {
      // a space or a line's end made up by the engine has no size
      if (!(width > 0 && height > 0)) continue;
      const line = boxes.at(-1);
      const middle = y + height / 2;
      if (line && middle > line.y && middle < line.y + line.height) {
        const [right, foot] = [
          Math.max(line.x + line.width, x + width),
          Math.max(line.y + line.height, y + height),
        ];
        line.x = Math.min(line.x, x);
        line.y = Math.min(line.y, y);
        line.width = right - line.x;
        line.height = foot - line.y;
      } else boxes.push({ x, y, width, height });
    }
  }
  return boxes;
}

/** The text of a page from that of each of its letters, and where a match in it is among the letters:
 * the engine leaves some out of a text (the mark of a word cut at a line's end). */
export function lettersOf(letters: readonly string[]) {
  const text = letters.join("");
  const at: number[] = [];
  letters.forEach((letter, i) => {
    for (let n = 0; n < letter.length; n++) at.push(i);
  });
  return {
    text,
    among: ({ from, to }: FoundMatch): FoundMatch => ({
      from: at[from] ?? letters.length,
      to: (at[to - 1] ?? letters.length - 1) + 1,
    }),
  };
}

/** What is marked in the document, and how to mark it. */
export function useFound(engine: Engine, pdf: PdfDocumentObject) {
  const [shown, setShown] = useState<FoundOnPage>();
  const turn = useRef(0);
  const stop = useRef<(() => void) | undefined>(undefined);
  const clear = useCallback(() => {
    turn.current++;
    stop.current?.();
    stop.current = undefined;
    setShown(undefined);
  }, []);
  /** Marks `found` on `page`; `then` hears where the match is that the reader was shown. */
  const show = useCallback(
    (page: number, found: FoundText | undefined, then: (y: number) => void) => {
      clear();
      const at = pdf.pages[page - 1];
      if (!found || !at) return;
      const mine = turn.current;
      const nothing = () => {}; // the page is shown all the same
      engine.getPageGeometry(pdf, at).wait((geometry) => {
        const last = geometry.runs.at(-1);
        const charCount = last ? last.charStart + last.glyphs.length : 0;
        if (!charCount || mine !== turn.current) return;
        const each = Array.from({ length: charCount }, (_, charIndex) => ({
          pageIndex: page - 1,
          charIndex,
          charCount: 1,
        }));
        engine.getTextSlices(pdf, each).wait((letters) => {
          if (mine !== turn.current) return;
          const { text, among } = lettersOf(letters);
          const matches = foundIn(text, found);
          const nearest = nearestFound(text, matches, found.near);
          const boxes = matches.map((match) => boxesOf(geometry, among(match)));
          setShown({ page, matches: boxes, nearest });
          const first = boxes[nearest]?.[0];
          if (first) then(first.y);
        }, nothing);
      }, nothing);
    },
    [engine, pdf, clear],
  );
  /** Waits in `view` for the reader to move on, also once the page is scrolled away and not drawn. */
  const watch = useCallback(
    (view: HTMLElement) => {
      stop.current ??= untilMovedOn(view, clear);
    },
    [clear],
  );
  useEffect(() => () => stop.current?.(), []);
  return useMemo(() => ({ shown, show, watch }), [shown, show, watch]);
}

/** The boxes of one page, over it. */
export function FoundLayer(p: {
  found: ReturnType<typeof useFound>;
  documentId: string;
  page: number;
}) {
  const { shown, watch } = p.found;
  const scale = useDocumentState(p.documentId)?.scale ?? 1;
  const layer = useRef<HTMLDivElement>(null);
  const here = shown?.page === p.page ? shown : undefined;
  useEffect(() => {
    const view = here && layer.current?.closest<HTMLElement>("[data-keeps-scroll]");
    if (view) watch(view);
  }, [here, watch]);
  if (!here) return null;
  return (
    <div ref={layer} data-found="" className="pointer-events-none absolute inset-0">
      {here.matches.flatMap((boxes, i) =>
        boxes.map(({ x, y, width, height }, line) => (
          <div
            key={`${i} ${line}`}
            className="absolute rounded-xs mix-blend-multiply"
            style={{
              left: x * scale,
              top: y * scale,
              width: width * scale,
              height: height * scale,
              backgroundColor: `var(--sw-found${i === here.nearest ? "-nearest" : ""})`,
            }}
          />
        )),
      )}
    </div>
  );
}
