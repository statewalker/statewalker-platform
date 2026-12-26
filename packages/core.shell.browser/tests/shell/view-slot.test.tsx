// A view's slot: the views the runtime put there, drawn in the order they came, and the link that
// stands for one it did not.

import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@statewalker/webrun-views-react", async (original) => {
  const { createContext } = await import("react");
  return {
    ...(await original<object>()),
    SurfaceCtx: createContext({ mirror: {} }),
    ViewsSurface: ({ surfaceId }: { surfaceId: string }) => <p>{`view ${surfaceId}`}</p>,
  };
});

const { ClosedView, Slot } = await import("../../src/shell/view-slot.js");
const { pageSurfaces } = await import("../../src/shell/surfaces.js");

afterEach(cleanup);

const at = (view: string | null, slot: string) => ({ surface: { type: "t", in: { view, slot } } });
const models: Record<string, unknown> = {
  host: { surface: { type: "t" } },
  a: at("host", "body"),
  other: at("host", "side"),
  b: at("host", "body"),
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
    context: { page: expect.any(String), command: "x/show", args: { p: 1 } },
  });
});
