// How many of a row's buttons fit in it: those that don't go in a "…" menu. A button's width is
// kept as it was last drawn, for when it has room again.

import { type RefObject, useLayoutEffect, useRef, useState } from "react";

/** The room between two buttons, and a button with it. */
const GAP = 2;
const BUTTON = 30;

/** How many of `widths` fit in `room`; when not all do, with `more` kept for the button of the
 * others. */
export function fitting(widths: readonly number[], room: number, more: number): number {
  const total = widths.reduce((n, w) => n + w, 0);
  if (total <= room) return widths.length;
  let left = room - more;
  const at = widths.findIndex((w) => {
    left -= w;
    return left < 0;
  });
  return Math.max(at, 0);
}

/** How many of the `ids` fit in the element `row`, whose buttons say theirs (`data-fit`). All of
 * them where nothing is measured (a test). */
export function useFitting(row: RefObject<HTMLElement | null>, ids: readonly string[]): number {
  const [count, setCount] = useState(Number.POSITIVE_INFINITY);
  const widths = useRef(new Map<string, number>());
  const names = ids.join("\n");
  useLayoutEffect(() => {
    const element = row.current;
    if (!element) return;
    const own = names ? names.split("\n") : [];
    const measure = () => {
      for (const button of element.querySelectorAll<HTMLElement>("[data-fit]")) {
        const { marginInlineStart } = getComputedStyle(button);
        const width = button.offsetWidth + (Number.parseFloat(marginInlineStart) || 0) + GAP;
        if (button.offsetWidth) widths.current.set(button.dataset.fit ?? "", width);
      }
      const style = getComputedStyle(element);
      const padding =
        (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
      const room = element.clientWidth - padding;
      // not drawn yet, or out of view: measured again once it is
      if (room <= 0) return setCount(Number.POSITIVE_INFINITY);
      setCount(
        fitting(
          own.map((id) => widths.current.get(id) ?? BUTTON),
          room,
          BUTTON,
        ),
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const resize = new ResizeObserver(measure);
    resize.observe(element);
    return () => resize.disconnect();
  }, [row, names]);
  return Math.min(count, ids.length);
}
