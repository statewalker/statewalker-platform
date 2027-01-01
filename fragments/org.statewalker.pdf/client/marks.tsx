// Areas that a person marks on the pages, for a tool that works on them: boxes drawn with the
// pointer.

import { useDocumentState } from "@embedpdf/core/react";
import { type PointerEvent, useMemo, useState } from "react";
import type { Area } from "../src/api.js";

/** Less is a click, in pixels. */
const SMALL = 4;

/** A box as it is drawn here: on its page before the page's own turn. */
type Mark = Area;
/** A box as the page is shown, once it has made its own turn of so many quarters to the right. */
export function turned(
  { page, left, top, width, height }: Mark,
  size: { width: number; height: number },
  quarters: number,
): Area {
  const right = size.width - left - width;
  const below = size.height - top - height;
  const sides = { page, width: height, height: width };
  if (quarters === 1) return { ...sides, left: below, top: left };
  if (quarters === 2) return { page, left: right, top: below, width, height };
  if (quarters === 3) return { ...sides, left: top, top: right };
  return { page, left, top, width, height };
}

export interface MarksState {
  on: boolean;
  marks: Mark[];
  /** The same, as the pages are shown. */
  areas: Area[];
  toggle(): void;
  clear(): void;
  add(mark: Mark, size: { width: number; height: number }): void;
  remove(mark: Mark): void;
}

/** `turnOf`: how many quarters to the right a page is turned by itself. */
export function useMarks(turnOf: (page: number) => number): MarksState {
  const [on, setOn] = useState(false);
  const [all, setAll] = useState<{ mark: Mark; area: Area }[]>([]);
  return useMemo(
    () => ({
      on,
      marks: all.map(({ mark }) => mark),
      areas: all.map(({ area }) => area),
      toggle: () => setOn((on) => !on),
      clear: () => setAll([]),
      add: (mark, size) =>
        setAll((all) => [...all, { mark, area: turned(mark, size, turnOf(mark.page)) }]),
      remove: (mark) => setAll((all) => all.filter((its) => its.mark !== mark)),
    }),
    [on, all, turnOf],
  );
}

/** The boxes of one page, over it, and while marking is on the one that is being drawn. */
export function Marks(p: { marks: MarksState; documentId: string; page: number }) {
  const { marks, page } = p;
  const scale = useDocumentState(p.documentId)?.scale ?? 1;
  const [from, setFrom] = useState<{ x: number; y: number }>();
  const [to, setTo] = useState<{ x: number; y: number }>();
  if (!marks.on) return null;
  const box = from &&
    to && {
      left: Math.min(from.x, to.x),
      top: Math.min(from.y, to.y),
      width: Math.abs(from.x - to.x),
      height: Math.abs(from.y - to.y),
    };
  /** Where the pointer is on the page, also on one that is turned, and within its edges. */
  const at = ({ nativeEvent: { offsetX, offsetY }, currentTarget }: PointerEvent) => ({
    x: Math.min(currentTarget.clientWidth, Math.max(0, offsetX)),
    y: Math.min(currentTarget.clientHeight, Math.max(0, offsetY)),
  });
  return (
    <>
      <div
        data-marking=""
        className="absolute inset-0 cursor-crosshair touch-none"
        onPointerDown={(e) => {
          // the page would take it for a selection
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          setFrom(at(e));
          setTo(undefined);
        }}
        onPointerMove={(e) => {
          if (from) setTo(at(e));
        }}
        onPointerCancel={() => setFrom(undefined)}
        onPointerUp={({ currentTarget: { clientWidth, clientHeight } }) => {
          if (box && box.width > SMALL && box.height > SMALL)
            marks.add(
              {
                page,
                left: box.left / scale,
                top: box.top / scale,
                width: box.width / scale,
                height: box.height / scale,
              },
              { width: clientWidth / scale, height: clientHeight / scale },
            );
          setFrom(undefined);
          setTo(undefined);
        }}
      >
        {box ? <div className={`pointer-events-none ${LOOK}`} style={box} /> : null}
      </div>
      {marks.marks
        .filter((area) => area.page === page)
        .map((area) => (
          <button
            key={`${area.left} ${area.top} ${area.width} ${area.height}`}
            type="button"
            aria-label={`${page}: ${Math.round(area.left)}, ${Math.round(area.top)}`}
            className={`cursor-pointer ${LOOK}`}
            style={{
              left: area.left * scale,
              top: area.top * scale,
              width: area.width * scale,
              height: area.height * scale,
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => marks.remove(area)}
          />
        ))}
    </>
  );
}
const LOOK = "absolute border-2 border-red-600 bg-black/40";
