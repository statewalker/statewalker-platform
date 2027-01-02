// What the map where a region is chosen does, whatever draws it (./chooser with WebGL, ./simple-chooser
// without), and the hand that draws an area on it.

import type { Box, Drawn, Flavor, Region } from "../src/api.js";

export interface Choosing {
  restyle(drawn: Drawn, flavor: Flavor, language: string): Promise<void>;
  /** The regions that are on the server. */
  here(regions: readonly Region[]): void;
  choose(box: Box | undefined, go?: boolean): void;
  look(box: Box): void;
  /** The next drag draws an area: it, or nothing when the hand did not move. */
  draw(): Promise<Box | undefined>;
  resize(): void;
  dispose(): void;
}

export const REGION_COLORS = {
  light: { here: "#3b6fd4", chosen: "#d4543b" },
  dark: { here: "#7da2f0", chosen: "#f0907d" },
};

/** The area that the next drag on `element` draws, told while it grows. */
export function drawnBox(
  element: HTMLElement,
  placeOf: (point: { x: number; y: number }) => { lng: number; lat: number },
  grows: (box: Box) => void,
): { box: Promise<Box | undefined>; stop(): void } {
  const { promise, resolve } = Promise.withResolvers<Box | undefined>();
  let from: { x: number; y: number } | undefined;
  const at = (e: PointerEvent) => {
    const { left, top } = element.getBoundingClientRect();
    return { x: e.clientX - left, y: e.clientY - top };
  };
  const box = (to: { x: number; y: number }): Box => {
    const a = placeOf(from ?? to);
    const b = placeOf(to);
    return [
      Math.min(a.lng, b.lng),
      Math.min(a.lat, b.lat),
      Math.max(a.lng, b.lng),
      Math.max(a.lat, b.lat),
    ];
  };
  const ended = new AbortController();
  const over = (answer?: Box) => {
    ended.abort();
    element.style.cursor = "";
    resolve(answer);
  };
  const on = (type: string, hear: (e: PointerEvent) => void) =>
    element.addEventListener(type, hear as (e: Event) => void, {
      capture: true,
      signal: ended.signal,
    });
  on("pointerdown", (e) => {
    from = at(e);
    element.setPointerCapture(e.pointerId);
  });
  on("pointermove", (e) => {
    if (from) grows(box(at(e)));
  });
  on("pointerup", (e) => {
    const to = at(e);
    const far = from && Math.abs(to.x - from.x) > 4 && Math.abs(to.y - from.y) > 4;
    over(far ? box(to) : undefined);
  });
  on("pointercancel", () => over());
  element.style.cursor = "crosshair";
  return { box: promise, stop: () => over() };
}
