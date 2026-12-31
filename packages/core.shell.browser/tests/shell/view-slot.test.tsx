// A view's slot: the views the runtime put there, drawn in the order of their calls, and the link that
// stands for one it did not.

import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { usePanelId } from "../../src/shell/panel.js";

vi.mock("@statewalker/webrun-views-react", async (original) => {
  const { createContext } = await import("react");
  return {
    ...(await original<object>()),
    SurfaceCtx: createContext({ mirror: {} }),
    ViewsSurface: ({ surfaceId }: { surfaceId: string }) => (
      <p data-panel={usePanelId("none")}>{`view ${surfaceId}`}</p>
    ),
  };
});

const { ClosedView, Embed, Slot } = await import("../../src/shell/view-slot.js");
const { pageSurfaces } = await import("../../src/shell/surfaces.js");

afterEach(cleanup);

const at = (view: string | null, slot: string, more: object = {}) => ({
  surface: { type: "t", in: { view, slot, ...more } },
});
const models: Record<string, unknown> = {
  host: { surface: { type: "t" } },
  b: at("host", "body", { order: 2 }),
  a: at("host", "body", { order: 1 }),
  other: at("host", "side"),
  late: at("host", "one", { order: 4, one: true }),
  early: at("host", "one", { order: 3, one: true }),
  inner: at("a", "body"),
  hidden: at(null, "body"),
};
const run = vi.fn();
const client = {
  surfaceIds: () => Object.keys(models),
  model: (id: string) => models[id],
  surface: () => ({}),
  onChange: () => () => undefined,
  run,
};
const props = (surfaceId: string, more: object = {}) =>
  ({ client, surfaceId, props: more }) as never as ComponentProps;

it("draws what is in its own view and of its name", () => {
  render(<Slot {...props("host", { name: "body" })} />);
  expect(screen.getAllByText(/^view/).map((e) => e.textContent)).toEqual(["view a", "view b"]);
});

it("in a slot for one, draws the last shown alone", () => {
  render(<Slot {...props("host", { name: "one" })} />);
  expect(screen.getAllByText(/^view/).map((e) => e.textContent)).toEqual(["view late"]);
});

it("gives each a panel of its own: its tools and outline are not those of the view it is in", () => {
  render(<Slot {...props("host", { name: "body" })} />);
  expect(screen.getByText("view a").dataset.panel).toBe("a");
});

it("draws nothing while it is empty", () => {
  const { container } = render(<Slot {...props("b", { name: "body" })} />);
  expect(container.innerHTML).toBe("");
});

it("tells a view in a slot from a panel, and the outermost view it is in", () => {
  const model = (id: string) => models[id];
  expect(pageSurfaces.slot(models.host)).toBeUndefined();
  // the view it is in may be hidden from this member: still no panel
  expect(pageSurfaces.slot(models.hidden)).toBeDefined();
  expect(pageSurfaces.outermost("inner", model)).toBe("host");
  expect(pageSurfaces.outermost("host", model)).toBe("host");
});

it("the link says why, and opens the view by itself", () => {
  models.link = { reason: "Already shown above", open: "Open", command: "x/show", args: { p: 1 } };
  render(<ClosedView {...props("link")} />);
  expect(screen.getByText(/Already shown above/)).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(run).toHaveBeenCalledWith("workbench", {
    name: "run",
    context: { page: expect.any(String), command: "x/show", args: { p: 1 }, show: true },
  });
  // nothing to open again: only why
  cleanup();
  models.link = { reason: "Too large", open: "" };
  render(<ClosedView {...props("link")} />);
  expect(screen.queryByRole("button")).toBeNull();
});

/** Sees what it observes when `show` is called. */
class Sees {
  static all: Sees[] = [];
  constructor(readonly seen: (entries: { isIntersecting: boolean }[]) => void) {
    Sees.all.push(this);
  }
  observe() {}
  disconnect() {
    Sees.all = Sees.all.filter((other) => other !== this);
  }
  static show() {
    for (const { seen } of Sees.all) seen([{ isIntersecting: true }]);
  }
}
const embed = (name: string, children?: ReactNode) => (
  <Embed client={client as never} surfaceId="host" name={name}>
    {children}
  </Embed>
);
const filled = (go = false) => [
  "workbench",
  { name: "fill", context: { view: "host", slot: "call x", ...(go ? { go } : {}) } },
];

it("asks for a slot's own call once it is seen, again while it is empty, then shows what stands there", () => {
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", Sees);
  run.mockClear();
  try {
    const { unmount } = render(embed("call x", "its source"));
    expect(run).not.toHaveBeenCalled();
    act(() => Sees.show());
    expect(run.mock.calls).toEqual([filled()]);
    expect(screen.queryByText("its source")).toBeNull();
    act(() => vi.advanceTimersByTime(2000));
    expect(run.mock.calls.length).toBeGreaterThan(2);
    screen.getByText("its source");
    act(() => vi.advanceTimersByTime(60_000));
    const asked = run.mock.calls.length;
    act(() => vi.advanceTimersByTime(60_000));
    expect(run).toHaveBeenCalledTimes(asked);
    unmount();
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

it("draws what is there without asking; Refresh and Show run it again, as the page's own member", () => {
  vi.stubGlobal("IntersectionObserver", Sees);
  run.mockClear();
  models.shown = at("host", "call x");
  try {
    const { unmount } = render(embed("call x"));
    act(() => Sees.show());
    screen.getByText("view shown");
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(run.mock.calls).toEqual([filled(true)]);
    unmount();
    // a line that stands for the view has its own button
    models.shown = {
      ...at("host", "call x"),
      reason: "Runs once asked",
      open: "Show",
      fill: { in: "host", slot: "call x" },
    };
    models["workbench-dialogs-ann"] = {};
    const { unmount: gone } = render(
      <>
        {embed("call x")}
        <ClosedView {...props("shown")} />
      </>,
    );
    expect(screen.queryByRole("button", { name: "Refresh" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(run).toHaveBeenLastCalledWith("workbench-dialogs-ann", filled(true)[1]);
    gone();
  } finally {
    vi.unstubAllGlobals();
    delete models.shown;
    delete models["workbench-dialogs-ann"];
  }
});

it("asks again for what says that it is outdated, once for each change", () => {
  vi.stubGlobal("IntersectionObserver", Sees);
  run.mockClear();
  try {
    models.shown = { ...at("host", "call x"), outdated: null };
    const { rerender, unmount } = render(embed("call x"));
    expect(run).not.toHaveBeenCalled();
    models.shown = { ...at("host", "call x"), outdated: 5 };
    rerender(embed("call x"));
    rerender(embed("call x"));
    expect(run.mock.calls).toEqual([filled(true)]);
    unmount();
  } finally {
    vi.unstubAllGlobals();
    delete models.shown;
  }
});

it("shows under a title what a fragment shows in the slot, and nothing where there is nothing", () => {
  vi.stubGlobal("IntersectionObserver", Sees);
  run.mockClear();
  models.noted = {
    surface: { type: "t", filled: [{ slot: "side", name: "side x", title: "Links" }] },
  };
  try {
    const drawn = () => render(<Slot {...props("noted", { name: "side" })} />);
    // asked for as soon as it is seen
    const first = drawn();
    act(() => Sees.show());
    expect(run).toHaveBeenCalledWith("workbench", {
      name: "fill",
      context: { view: "noted", slot: "side x" },
    });
    expect(screen.queryByText("Links")).toBeNull();
    first.unmount();
    models.shown = at("noted", "side x");
    const { unmount } = drawn();
    screen.getByText("Links");
    screen.getByText("view shown");
    unmount();
    // a line nobody asked for is not drawn; one that says that it failed is
    models.shown = { ...at("noted", "side x"), why: "repeated", reason: "Already shown above" };
    const { container, unmount: gone } = drawn();
    expect(container.textContent).toBe("");
    gone();
    models.shown = { ...at("noted", "side x"), why: "failed", fill: {} };
    drawn();
    screen.getByText("Links");
  } finally {
    vi.unstubAllGlobals();
    delete models.shown;
    delete models.noted;
  }
});
