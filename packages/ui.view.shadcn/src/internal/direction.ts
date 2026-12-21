// Right-to-left (statewalker-root ADR rtl-and-white-labelling, decision 4): the direction an
// element is written in, from the nearest `dir` (the page's, a panel's, or DockView's own
// left-to-right one), and the arrow keys read for it, so Right is "towards the text's end"; and
// the direction Radix's primitives take, from `DirectionProvider`.

import { Direction } from "radix-ui";
import { createElement, type ReactElement, type ReactNode } from "react";

/** Whether `el` is written right-to-left: its nearest `dir` says `rtl`. */
export function isRtl(el: Element | null | undefined): boolean {
  return el?.closest("[dir]")?.getAttribute("dir") === "rtl";
}

/** The key as a left-to-right reader means it: ArrowLeft and ArrowRight swapped under rtl,
 * every other key as it is. */
export function inlineKey(key: string, el: Element | null | undefined): string {
  if (!isRtl(el)) return key;
  return key === "ArrowLeft" ? "ArrowRight" : key === "ArrowRight" ? "ArrowLeft" : key;
}

/** The direction for Radix's primitives under it (menus and submenus, tabs, toolbars, toggle and
 * radio groups, sliders): they read this, not the document's `dir`. The page wraps itself in one,
 * from its language. */
export function DirectionProvider({
  dir,
  children,
}: {
  dir: "ltr" | "rtl";
  children?: ReactNode;
}): ReactElement {
  return createElement(Direction.DirectionProvider, { dir }, children);
}

/** The direction the nearest `DirectionProvider` gives (`"ltr"` without one), or `local`. */
export function useDirection(local?: "ltr" | "rtl"): "ltr" | "rtl" {
  return Direction.useDirection(local);
}
