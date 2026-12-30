// How much of a row its name needs, and what else fits beside it: a list shows the names first, the
// rest as there is place for it. Widths are measured on a canvas, once per text and font, so a
// folder of thousands of files costs no layout.

import { useEffect, useState } from "react";

let canvas: CanvasRenderingContext2D | null | undefined;
const measured = new Map<string, number>();
/** Texts kept measured. */
const KEPT = 20_000;

/** The width of `text` in `font` (a canvas's, "14px Inter"), in pixels. */
export function widthOf(text: string, font: string): number {
  const key = `${font}\n${text}`;
  const known = measured.get(key);
  if (known !== undefined) return known;
  if (canvas === undefined) canvas = document.createElement("canvas").getContext("2d");
  let width = text.length * 7.5;
  if (canvas) {
    canvas.font = font;
    width = canvas.measureText(text).width;
  }
  if (measured.size >= KEPT) measured.clear();
  measured.set(key, Math.ceil(width));
  return Math.ceil(width);
}

/** An element's width inside its padding and the font of its rows; the width is undefined until it
 * is laid out. Read again when it is resized. */
export function useRoom(box: React.RefObject<HTMLElement | null>): {
  width: number | undefined;
  font: string;
} {
  const [room, setRoom] = useState<{ width: number | undefined; font: string }>({
    width: undefined,
    font: "14px sans-serif",
  });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const update = () => {
      const width = el.clientWidth || undefined;
      const row = getComputedStyle(el.querySelector("[data-uri]") ?? el);
      // selected rows are bolder: the names are measured so, and nothing moves when one is picked
      const font = `500 ${row.fontSize || "14px"} ${row.fontFamily || "sans-serif"}`;
      setRoom((was) => (was.width === width && was.font === font ? was : { width, font }));
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(el);
    return () => resize.disconnect();
  }, [box]);
  return room;
}

/** How many of `widths`, in their order (the most wanted first), fit in `room`: the first that does
 * not ends it. All of them where the room is not known. */
export function fitting(room: number | undefined, widths: readonly number[]): number {
  if (room === undefined) return widths.length;
  let left = room;
  for (const [i, width] of widths.entries()) {
    left -= width;
    if (left < 0) return i;
  }
  return widths.length;
}

/** The part of the names that a list's columns leave whole; the few longer ones take the columns'
 * place in their own rows. */
const WHOLE = 0.8;

/** How many columns a list shows beside its names: those left when the names are whole, but for the
 * few longest: these keep no column away from the other rows, their own rows give them up
 * (`givenUp`). */
export function columnsFitting(
  width: number | undefined,
  names: readonly number[],
  columns: readonly number[],
): number {
  if (width === undefined) return columns.length;
  const sorted = [...names].sort((a, b) => a - b);
  const most = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * WHOLE))] ?? 0;
  return fitting(width - most, columns);
}

/** How many of the shown `columns`, from the one beside the name, a row gives up for its name to be
 * whole: the others stay in line with those of the other rows. */
export function givenUp(
  width: number | undefined,
  name: number,
  columns: readonly number[],
): number {
  if (width === undefined) return 0;
  let left = width - name - columns.reduce((sum, c) => sum + c, 0);
  let n = 0;
  while (left < 0 && n < columns.length) left += columns[n++] ?? 0;
  return n;
}
