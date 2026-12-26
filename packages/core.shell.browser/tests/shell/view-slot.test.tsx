// A view's slot: the views the runtime put there, drawn in the order of their calls, and the link that
// stands for one it did not.

import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

const { ClosedView, Slot } = await import("../../src/shell/view-slot.js");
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
