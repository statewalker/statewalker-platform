// @vitest-environment jsdom
// What the page keeps of its views (statewalker-platform#746): when the runtime is told, what is
// read of what it tells, and what a view drawn again starts from.

import { viewStateId } from "@statewalker/core.sdk/views";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  instanceState,
  LONGEST,
  type StatesLink,
  useViewState,
  ViewStates,
  viewStates,
} from "../../src/shell/view-states.js";

function link(models: Record<string, unknown> = {}) {
  const listeners = new Set<(id: string) => void>();
  const keep = vi.fn((_view: string, _state: object) => Promise.resolve());
  const made: StatesLink = {
    page: "here",
    keep,
    client: {
      surfaceIds: () => Object.keys(models),
      surface: (id) => models[id],
      model: (id) => models[id],
      onChange: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
  };
  const arrives = (id: string, model: unknown) => {
    models[id] = model;
    for (const listener of listeners) listener(id);
  };
  return { link: made, keep, arrives };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("tells the runtime soon after a change, now and then while they go on, and once", () => {
  const states = new ViewStates();
  const { link: to, keep } = link();
  states.connect(to);
  let at = 0;
  states.keep("v", "cursor", () => at);
  at = 1;
  states.changed("v");
  expect(keep).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  expect(keep.mock.calls).toEqual([["v", { cursor: 1 }]]);
  // the same again is not told
  states.changed("v");
  vi.advanceTimersByTime(1000);
  expect(keep).toHaveBeenCalledTimes(1);
  // someone types without a pause for six seconds
  for (let i = 0; i < 12; i++) {
    at++;
    states.changed("v");
    vi.advanceTimersByTime(500);
  }
  expect(keep).toHaveBeenCalledTimes(2);
});

it("tells it at once when asked, and what a part was as its component goes", () => {
  const states = new ViewStates();
  const { link: to, keep } = link();
  states.connect(to);
  const state = instanceState(() => "v", states);
  let at = 1;
  const off = state.keep("cursor", () => at);
  state.changed();
  states.tellAll();
  expect(keep).toHaveBeenLastCalledWith("v", { cursor: 1 });
  at = 2;
  off();
  expect(keep).toHaveBeenLastCalledWith("v", { cursor: 2 });
  expect(state.get("cursor")).toBe(2);
});

it("a view drawn in a new place before it goes from the last is kept from the new one", () => {
  const states = new ViewStates();
  const offOld = states.keep("v", "cursor", () => "old");
  states.keep("v", "cursor", () => "new");
  offOld();
  states.changed("v");
  states.tellAll();
  expect(states.get("v", "cursor")).toBe("new");
});

it("a part that fails to be read keeps the last, and the others are told", () => {
  const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const states = new ViewStates();
  const { link: to, keep } = link();
  states.connect(to);
  states.set("v", "bad", 1);
  states.keep("v", "bad", () => {
    throw new Error("no");
  });
  states.set("v", "zoom", 2);
  states.tellAll();
  expect(keep).toHaveBeenLastCalledWith("v", { bad: 1, zoom: 2 });
  warned.mockRestore();
});

it("the longest parts stay on this page when all of them are too long", () => {
  const states = new ViewStates();
  const { link: to, keep } = link();
  states.connect(to);
  states.set("v", "history", "x".repeat(LONGEST));
  states.set("v", "cursor", 3);
  states.tellAll();
  expect(keep).toHaveBeenLastCalledWith("v", { cursor: 3 });
  expect(states.get("v", "history")).toHaveLength(LONGEST);
});

it("what did not reach the runtime is told again once connected", async () => {
  const states = new ViewStates();
  const { link: to, keep } = link();
  states.connect(to);
  keep.mockRejectedValueOnce(new Error("away"));
  states.set("v", "zoom", 2);
  states.tellAll();
  await vi.advanceTimersByTimeAsync(0);
  states.tellAll();
  expect(keep).toHaveBeenCalledTimes(2);
});

it("reads what the runtime holds, and what another page tells unless this one has newer", () => {
  const states = new ViewStates();
  const id = viewStateId("ann", "v");
  const { link: to, arrives } = link({
    [id]: { view: "v", state: { zoom: 1 }, page: "there" },
    other: { view: "x", state: { zoom: 9 } },
  });
  states.connect(to);
  expect(states.get("v", "zoom")).toBe(1);
  expect(states.get("x", "zoom")).toBeUndefined();
  arrives(id, { view: "v", state: { zoom: 2 }, page: "there" });
  expect(states.get("v", "zoom")).toBe(2);
  states.set("v", "zoom", 3);
  arrives(id, { view: "v", state: { zoom: 4 }, page: "there" });
  expect(states.get("v", "zoom")).toBe(3);
  states.tellAll();
  // this page's own, echoed late
  arrives(id, { view: "v", state: { zoom: 2 }, page: "here" });
  expect(states.get("v", "zoom")).toBe(3);
});

it("a moved file's view takes its state along", () => {
  const states = new ViewStates();
  states.keep("from", "cursor", () => 7);
  states.moved("from", "to");
  expect(states.get("to", "cursor")).toBe(7);
  expect(states.get("from", "cursor")).toBeUndefined();
});

it("useViewState: a component drawn again starts from its last value, unless it is of another kind", () => {
  let set: (n: number) => void = () => undefined;
  const Zoom = ({ view }: { view: string }) => {
    const [zoom, setZoom] = useViewState(view, "zoom", 1);
    set = setZoom;
    return <p>{`zoom ${zoom}`}</p>;
  };
  const first = render(<Zoom view="hook" />);
  act(() => set(3));
  expect(screen.getByText("zoom 3")).toBeTruthy();
  first.unmount();
  const second = render(<Zoom view="hook" />);
  expect(screen.getByText("zoom 3")).toBeTruthy();
  second.unmount();
  viewStates.set("hook", "zoom", "wide");
  render(<Zoom view="hook" />);
  expect(screen.getByText("zoom 1")).toBeTruthy();
});
