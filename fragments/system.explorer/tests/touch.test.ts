// The page's long press (#635): a finger held on a row presses it once, after LONG_PRESS_MS,
// and the click its release makes is swallowed; a moving finger scrolls; a mouse never presses.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LONG_PRESS_MS, longPress } from "../client/touch.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const at = (x: number, y: number, pointerType = "touch") => ({
  clientX: x,
  clientY: y,
  pointerType,
});

describe("long press", () => {
  it("presses a row a finger rests on, at its point, and swallows the release's click", () => {
    const tracker = longPress();
    const onPress = vi.fn();
    const row = tracker.row(onPress);
    row.onPointerDown(at(10, 20));
    vi.advanceTimersByTime(LONG_PRESS_MS - 1);
    expect(onPress).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onPress).toHaveBeenCalledWith({ clientX: 10, clientY: 20 });
    row.onPointerUp();
    expect(tracker.consumeClick()).toBe(true);
    expect(tracker.consumeClick()).toBe(false);
  });

  it("leaves a tap's click alone", () => {
    const tracker = longPress();
    const onPress = vi.fn();
    const row = tracker.row(onPress);
    row.onPointerDown(at(10, 20));
    vi.advanceTimersByTime(100);
    row.onPointerUp();
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(onPress).not.toHaveBeenCalled();
    expect(tracker.consumeClick()).toBe(false);
  });

  it("does not press when the finger moves (a scroll) or for a mouse", () => {
    const tracker = longPress();
    const onPress = vi.fn();
    const row = tracker.row(onPress);
    row.onPointerDown(at(10, 20));
    row.onPointerMove({ clientX: 10, clientY: 45 });
    vi.advanceTimersByTime(LONG_PRESS_MS);
    row.onPointerDown(at(10, 20, "mouse"));
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(onPress).not.toHaveBeenCalled();
  });
});
