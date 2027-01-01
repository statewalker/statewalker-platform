// What a person draws on the pages, for a tool that works on it: boxes around parts of them, or
// lines by hand.

import { useDocumentState } from "@embedpdf/core/react";
import { type PointerEvent, useMemo, useState } from "react";
import type { Area, Line, PageTool } from "../src/api.js";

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

/** A line as the page is shown, in the same way. */
export function turnedLine(
  { page, points }: Line,
  size: { width: number; height: number },
  quarters: number,
): Line {
  const at: number[] = [];
  for (let i = 0; i < points.length; i += 2) {
    const mark = { page, left: points[i] ?? 0, top: points[i + 1] ?? 0, width: 0, height: 0 };
    const { left, top } = turned(mark, size, quarters);
    at.push(round(left), round(top));
  }
  return { page, points: at };
}
const round = (n: number) => Math.round(n * 100) / 100;

export interface MarksState {
  /** What is being drawn, if anything. */
  on?: PageTool["draws"];
  marks: Mark[];
  /** The same, as the pages are shown. */
  areas: Area[];
  /** The lines as they are drawn here, and as the pages are shown. */
  lines: Line[];
  strokes: Line[];
  toggle(draws: PageTool["draws"]): void;
  /** Takes away all that was drawn with the tool in hand. */
  clear(): void;
  add(mark: Mark, size: Size): void;
  remove(mark: Mark): void;
  addLine(line: Line, size: Size): void;
  removeLastLine(): void;
}
type Size = { width: number; height: number };

/** `turnOf`: how many quarters to the right a page is turned by itself. */
export function useMarks(turnOf: (page: number) => number): MarksState {
  const [on, setOn] = useState<PageTool["draws"]>();
  const [all, setAll] = useState<{ mark: Mark; area: Area }[]>([]);
  const [drawn, setDrawn] = useState<{ line: Line; stroke: Line }[]>([]);
  return useMemo(
    () => ({
      on,
      marks: all.map(({ mark }) => mark),
      areas: all.map(({ area }) => area),
      lines: drawn.map(({ line }) => line),
      strokes: drawn.map(({ stroke }) => stroke),
      toggle: (draws) => setOn((on) => (on === draws ? undefined : draws)),
      clear: () => (on === "lines" ? setDrawn([]) : setAll([])),
      add: (mark, size) =>
        setAll((all) => [...all, { mark, area: turned(mark, size, turnOf(mark.page)) }]),
      remove: (mark) => setAll((all) => all.filter((its) => its.mark !== mark)),
      addLine: (line, size) =>
        setDrawn((all) => [...all, { line, stroke: turnedLine(line, size, turnOf(line.page)) }]),
      removeLastLine: () => setDrawn((all) => all.slice(0, -1)),
    }),
    [on, all, drawn, turnOf],
  );
}

/** What was drawn on one page, over it, and while a tool is in hand what is being drawn. */
export function Marks(p: { marks: MarksState; documentId: string; page: number }) {
  if (p.marks.on === "boxes") return <Boxes {...p} />;
  if (p.marks.on === "lines") return <Lines {...p} />;
  return null;
}

/** Where the pointer is on the page, also on one that is turned, and within its edges. */
const at = ({ nativeEvent: { offsetX, offsetY }, currentTarget }: PointerEvent) => ({
  x: Math.min(currentTarget.clientWidth, Math.max(0, offsetX)),
  y: Math.min(currentTarget.clientHeight, Math.max(0, offsetY)),
});
const SURFACE = "absolute inset-0 cursor-crosshair touch-none";

/** The lines drawn by hand: they become a part of the page as thick as they look here. */
function Lines(p: { marks: MarksState; documentId: string; page: number }) {
  const { marks, page } = p;
  const scale = useDocumentState(p.documentId)?.scale ?? 1;
  const [line, setLine] = useState<number[]>();
  const shown = marks.lines.filter((its) => its.page === page).map(({ points }) => points);
  return (
    <div
      data-drawing=""
      className={SURFACE}
      onPointerDown={(e) => {
        // the page would take it for a selection
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        const { x, y } = at(e);
        // a dot is a line too
        setLine([x / scale, y / scale, x / scale + 0.1, y / scale]);
      }}
      onPointerMove={(e) => {
        const { x, y } = at(e);
        setLine((line) => line && [...line, x / scale, y / scale]);
      }}
      onPointerCancel={() => setLine(undefined)}
      onPointerUp={({ currentTarget: { clientWidth, clientHeight } }) => {
        const size = { width: clientWidth / scale, height: clientHeight / scale };
        if (line) marks.addLine({ page, points: line }, size);
        setLine(undefined);
      }}
    >
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full">
        <g
          transform={`scale(${scale})`}
          className="fill-none stroke-[#0d1a73]"
          strokeWidth={INK}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {[...shown, ...(line ? [line] : [])].map((points) => (
            <polyline key={points.slice(0, 8).join()} points={points.join(" ")} />
          ))}
        </g>
      </svg>
    </div>
  );
}

function Boxes(p: { marks: MarksState; documentId: string; page: number }) {
  const { marks, page } = p;
  const scale = useDocumentState(p.documentId)?.scale ?? 1;
  const [from, setFrom] = useState<{ x: number; y: number }>();
  const [to, setTo] = useState<{ x: number; y: number }>();
  const box = from &&
    to && {
      left: Math.min(from.x, to.x),
      top: Math.min(from.y, to.y),
      width: Math.abs(from.x - to.x),
      height: Math.abs(from.y - to.y),
    };
  return (
    <>
      <div
        data-marking=""
        className={SURFACE}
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
/** As thick as org.statewalker.pdf-tools draws them, in points. */
const INK = 1.6;
const LOOK = "absolute border-2 border-red-600 bg-black/40";
