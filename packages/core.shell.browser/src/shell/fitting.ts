// How many of a row's buttons fit in it: those that don't go in a "…" menu. A button's width is
// kept as it was last drawn, for when it has room again.

import { type RefObject, useLayoutEffect, useRef, useState } from "react";

/** The room between two buttons, and a button with it. */
const GAP = 2;
const BUTTON = 30;
/** The room before a view's own control. */
const OWN = 8;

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

/** How many of the `ids` fit in the element `row` beside the `kept` ones, which always show; its
 * buttons say theirs (`data-fit`), and that of the others is `data-fit-more`. All of them where nothing is measured (a test). */
export function useFitting(
  row: RefObject<HTMLElement | null>,
  ids: readonly string[],
  kept: readonly string[] = [],
): number {
  const [count, setCount] = useState(Number.POSITIVE_INFINITY);
  const widths = useRef(new Map<string, number>());
  const others = useRef(BUTTON);
  /** What the widths were measured for. */
  const measured = useRef("");
  const names = ids.join("\n");
  const always = kept.join("\n");
  useLayoutEffect(() => {
    const element = row.current;
    if (!element) return;
    const buttons = names ? names.split("\n") : [];
    const measure = () => {
      // a button's width depends on what is shown before it: for the same row the widest counts,
      // else two counts could take turns for ever
      const now = `${element.clientWidth}\n${names}\n\n${always}`;
      const again = measured.current === now;
      measured.current = now;
      for (const button of element.querySelectorAll<HTMLElement>("[data-fit]")) {
        const { marginInlineStart } = getComputedStyle(button);
        const width = button.offsetWidth + (Number.parseFloat(marginInlineStart) || 0) + GAP;
        const id = button.dataset.fit ?? "";
        const was = again ? (widths.current.get(id) ?? 0) : 0;
        if (button.offsetWidth) widths.current.set(id, Math.max(width, was));
      }
      const more = element.querySelector<HTMLElement>("[data-fit-more]")?.offsetWidth;
      if (more) others.current = more + GAP;
      const style = getComputedStyle(element);
      const padding =
        (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
      const all = element.clientWidth - padding;
      // not drawn yet, or out of view: measured again once it is
      if (all <= 0) return setCount(Number.POSITIVE_INFINITY);
      const width = (id: string) => widths.current.get(id) ?? BUTTON;
      // a view's own small controls stay on the row; large ones (a find bar) have a row of their own
      const own = [...(element.querySelector("[data-tool-controls]")?.children ?? [])];
      const beside = own.reduce((n, e) => n + (e as HTMLElement).offsetWidth + OWN, 0);
      const inner = all - (beside <= all / 4 ? beside : 0);
      const taken = always ? always.split("\n").reduce((n, id) => n + width(id), 0) : 0;
      setCount(fitting(buttons.map(width), inner - taken, others.current));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const resize = new ResizeObserver(measure);
    resize.observe(element);
    const slot = element.querySelector("[data-tool-controls]");
    const controls = new MutationObserver(measure);
    if (slot) controls.observe(slot, { childList: true });
    return () => {
      resize.disconnect();
      controls.disconnect();
    };
    // once more when some have gone: the button of the others has its width then
  }, [row, names, always, count]);
  return Math.min(count, ids.length);
}
