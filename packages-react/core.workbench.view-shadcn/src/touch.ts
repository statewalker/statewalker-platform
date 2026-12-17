// PROTOTYPE: a long press on a touch screen (#635). Neither iOS nor a touch-emulating Chromium
// sends `contextmenu` for a finger held on a row, and the finger's release is a click, which opens
// the file. So a row tracks the press itself: a touch (or a pen) held `LONG_PRESS_MS` without
// moving runs `onPress` with the point (the row selects itself and opens its menu there), and the
// click its release makes is swallowed (`consumeClick`). A mouse is left alone.

/** How long a finger rests on a row before it is a long press. */
export const LONG_PRESS_MS = 450;

/** How far (CSS pixels) a finger may move and still press: farther, it scrolls. */
const SLOP = 10;

type Point = { clientX: number; clientY: number };
type Pointer = Point & { pointerType: string };

export interface LongPress {
  /** Pointer handlers for one row; `onPress(point)` runs after a long press on it. */
  row(onPress: (at: Point) => void): {
    onPointerDown(e: Pointer): void;
    onPointerMove(e: Point): void;
    onPointerUp(): void;
    onPointerCancel(): void;
  };
  /** True once, for the click that ends a long press: the click handler then does nothing. */
  consumeClick(): boolean;
}

/** One tracker per list: one finger presses one row at a time. */
export function longPress(): LongPress {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let start: Point | undefined;
  let pressed = false;
  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    start = undefined;
  };
  return {
    row: (onPress) => ({
      onPointerDown(e) {
        clear();
        pressed = false;
        if (e.pointerType === "mouse") return;
        const at = { clientX: e.clientX, clientY: e.clientY };
        start = at;
        timer = setTimeout(() => {
          timer = undefined;
          pressed = true;
          onPress(at);
        }, LONG_PRESS_MS);
      },
      onPointerMove(e) {
        if (start && Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > SLOP)
          clear();
      },
      onPointerUp: clear,
      onPointerCancel: clear,
    }),
    consumeClick() {
      const was = pressed;
      pressed = false;
      return was;
    },
  };
}
