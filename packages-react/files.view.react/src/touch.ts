// Touch on the tree's and the file panel's rows. A host's context menu opens from a touch's long
// press (Radix waits 700 ms) without a `contextmenu` event, so the row the finger rests on is
// described earlier, after `LONG_PRESS_MS`: the menu then acts on the pressed row. A tap (a touch
// released without moving) is told apart from a mouse click, so a tap on a file can open it, as a
// double click does with a mouse.
import type { PointerEvent } from "react";

/** How long a finger rests on a row before the row is taken as pressed (before the menu opens). */
export const LONG_PRESS_MS = 450;

/** How far (CSS pixels) a finger may move and still press: farther, it scrolls. */
const SLOP = 10;

export interface RowTouch {
  /** Pointer handlers for one row: `onPress` runs after a long press of a touch on it. */
  readonly row: (onPress: () => void) => {
    onPointerDown: (event: PointerEvent) => void;
    onPointerMove: (event: PointerEvent) => void;
    onPointerUp: () => void;
    onPointerCancel: () => void;
  };
  /**
   * Whether the click being handled comes from a tap (a touch or a pen, not a mouse), and not
   * from the release of a long press.
   */
  readonly tapped: () => boolean;
}

/** One tracker per list: at most one finger presses a row at a time. */
export function rowTouch(): RowTouch {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let start: { x: number; y: number } | undefined;
  let lastPointer = "mouse";
  let pressed = false;
  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    start = undefined;
  };
  return {
    row: (onPress) => ({
      onPointerDown: (event) => {
        lastPointer = event.pointerType;
        pressed = false;
        clear();
        if (event.pointerType === "mouse") return;
        start = { x: event.clientX, y: event.clientY };
        timer = setTimeout(() => {
          timer = undefined;
          pressed = true;
          onPress();
        }, LONG_PRESS_MS);
      },
      onPointerMove: (event) => {
        if (!start) return;
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > SLOP) clear();
      },
      onPointerUp: clear,
      onPointerCancel: clear,
    }),
    tapped: () => lastPointer !== "mouse" && !pressed,
  };
}
