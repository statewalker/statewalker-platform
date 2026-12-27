// @vitest-environment jsdom
// Where a view is scrolled: kept as its panel is taken out of the document, and found again in a
// view drawn anew (statewalker-platform#746). jsdom lays nothing out: the sizes are given here.

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keepScroll, SCROLL } from "../../src/shell/view-scroll.js";
import { ViewStates } from "../../src/shell/view-states.js";

let resized: (() => void)[] = [];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "Date"] });
  resized = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(heard: () => void) {
        resized.push(heard);
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

const size = (element: Element, clientHeight: number, scrollHeight = clientHeight) => {
  Object.defineProperty(element, "clientHeight", { configurable: true, value: clientHeight });
  Object.defineProperty(element, "clientWidth", { configurable: true, value: 80 });
  Object.defineProperty(element, "scrollHeight", { configurable: true, value: scrollHeight });
};

/** A panel 100 high whose second child scrolls; `scroll` as a person does. */
function panel(length = 1000) {
  const root = document.createElement("div");
  root.innerHTML = "<p></p><div><b tabindex='0'></b></div>";
  document.body.append(root);
  const area = root.children[1] as HTMLElement;
  size(root, 100);
  size(area, 100, length);
  area.scrollTo = ((to: ScrollToOptions) => {
    area.scrollTop = Math.min(to.top ?? 0, area.scrollHeight - area.clientHeight);
  }) as typeof area.scrollTo;
  const scroll = (top: number) => {
    area.scrollTop = top;
    area.dispatchEvent(new Event("scroll"));
  };
  return { root, area, scroll };
}

it("a panel hidden and shown again is where it was, though its start was all it had meanwhile", () => {
  const states = new ViewStates();
  const { root, area, scroll } = panel();
  keepScroll(root, "v", states);
  scroll(400);
  // taken out of the document: the scroller is at its start, and may say so late
  size(root, 0);
  scroll(0);
  for (const heard of resized) heard();
  size(root, 100);
  for (const heard of resized) heard();
  expect(area.scrollTop).toBe(400);
  expect(states.get("v", SCROLL)).toEqual({ "1": [400, 0, 80, 1000] });
});

it("moved in the document while it is seen, it is put back where it was", () => {
  const { root, area, scroll } = panel();
  const { again } = keepScroll(root, "v", new ViewStates());
  scroll(400);
  area.scrollTop = 0;
  again();
  expect(area.scrollTop).toBe(400);
});

it("a view drawn anew goes there once it is long enough", () => {
  const states = new ViewStates();
  states.set("v", SCROLL, { "1": [400, 0, 80, 1000] });
  const { root, area } = panel(150);
  keepScroll(root, "v", states);
  expect(area.scrollTop).toBe(50);
  size(area, 100, 1000);
  vi.advanceTimersToNextFrame();
  expect(area.scrollTop).toBe(400);
});

it("what comes late and moves it is made up for, until it stays there", () => {
  const states = new ViewStates();
  states.set("v", SCROLL, { "1": [400, 0, 80, 1000] });
  const { root, area } = panel();
  keepScroll(root, "v", states);
  area.scrollTop = 600;
  vi.advanceTimersToNextFrame();
  expect(area.scrollTop).toBe(400);
  for (let i = 0; i < 12; i++) vi.advanceTimersToNextFrame();
  area.scrollTop = 600;
  vi.advanceTimersToNextFrame();
  expect(area.scrollTop).toBe(600);
});

it("a narrower page is as far down in what it draws", () => {
  const states = new ViewStates();
  states.set("v", SCROLL, { "1": [400, 0, 160, 2000] });
  const { root, area } = panel();
  keepScroll(root, "v", states);
  expect(area.scrollTop).toBe(200);
});

it("a component that finds its own place is left to it, but put back when its panel moves", () => {
  const states = new ViewStates();
  const { root, area, scroll } = panel();
  area.dataset.keepsScroll = "";
  const { again } = keepScroll(root, "v", states);
  scroll(400);
  expect(states.get("v", SCROLL)).toBeUndefined();
  area.scrollTop = 0;
  again();
  expect(area.scrollTop).toBe(400);
});

it("whoever reads the end is at the end again, though more came", () => {
  const states = new ViewStates();
  const first = panel(1000);
  keepScroll(first.root, "v", states);
  first.scroll(900);
  first.root.remove();
  const { root, area } = panel(2000);
  keepScroll(root, "v", states);
  expect(area.scrollTop).toBe(1900);
});

it("the person, or the page for them, going elsewhere first is not taken back", () => {
  const states = new ViewStates();
  for (const leave of [
    (root: Element) => root.dispatchEvent(new Event("wheel")),
    () => states.going("v"),
  ]) {
    document.body.innerHTML = "";
    states.set("v", SCROLL, { "1": [400, 0, 80, 1000] });
    const { root, area } = panel(150);
    keepScroll(root, "v", states);
    leave(root);
    area.scrollTop = 7;
    size(area, 100, 1000);
    vi.advanceTimersToNextFrame();
    expect(area.scrollTop).toBe(7);
  }
});

it("tells the state at once when the view loses the focus, not as it moves inside", () => {
  const states = new ViewStates();
  const tell = vi.spyOn(states, "tell");
  const { root, area } = panel();
  const { stop } = keepScroll(root, "v", states);
  const inside = root.querySelector("b");
  area.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: inside }));
  expect(tell).not.toHaveBeenCalled();
  area.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: document.body }));
  expect(tell).toHaveBeenCalledWith("v");
  tell.mockClear();
  stop();
  expect(tell).toHaveBeenCalledWith("v");
});
