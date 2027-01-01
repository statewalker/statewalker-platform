// @vitest-environment jsdom
// How a small view (Problems, Outline) goes: by the cross of its tab, or all of its side by the
// button after the tabs (statewalker-platform#1136).

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { outlineComes } from "../../src/shell/outline-comes.js";
import { GroupEnd, SurfaceTab } from "../../src/shell/page.js";
import { CENTRE } from "../../src/shell/panel.js";
import { pageSides, type Side } from "../../src/shell/sides.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const off = () => ({ dispose() {} });
/** A tab, and what stands after the tabs, of a group at `side`; `undefined` is the centre. */
function group(side: Side | undefined, type = "grid", centre = !side) {
  vi.spyOn(pageSides, "at").mockReturnValue(side);
  vi.spyOn(pageSides, "isFolded").mockReturnValue(false);
  const fold = vi.spyOn(pageSides, "toggle").mockImplementation(() => {});
  const away = vi.spyOn(outlineComes, "folds").mockImplementation(() => {});
  const at = { id: "g", api: { location: { type } }, panels: centre ? [{ id: CENTRE }] : [] };
  const close = vi.fn();
  const api = {
    ...{ id: "problems", title: "Problems", isActive: true, close, group: at },
    ...{ onDidTitleChange: off, onDidActiveChange: off, onDidGroupChange: off },
    onDidLocationChange: off,
  };
  const containerApi = { onDidLayoutChange: off, onDidActivePanelChange: off, panels: [] };
  const tab = { api, containerApi, params: { surfaceId: "problems" } };
  const end = { activePanel: { id: "problems", api }, group: at, containerApi };
  render(
    <>
      <SurfaceTab {...(tab as unknown as Parameters<typeof SurfaceTab>[0])} />
      <GroupEnd {...(end as unknown as Parameters<typeof GroupEnd>[0])} />
    </>,
  );
  return { close, fold, away };
}

it.each(["end", "below"] as const)(
  "a view at the %s has a cross; a button hides its side",
  (at) => {
    const { close, fold, away } = group(at);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(close).toHaveBeenCalledOnce();
    expect(fold).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Hide These Panels" }));
    expect(fold).toHaveBeenCalledWith(at);
    // an Outline there stays away with it
    expect(away).toHaveBeenCalledWith(at);
  },
);

it("the view at the start has no cross, its icon hides it; a document has only its own", () => {
  group("start");
  expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  cleanup();
  group(undefined);
  expect(screen.getAllByRole("button", { name: "Close" })).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "Hide These Panels" })).toBeNull();
});

it("a view below one document alone, or between two, has its cross; no side folds with it", () => {
  const { close } = group(undefined, "grid", false);
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(close).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: "Hide These Panels" })).toBeNull();
});
