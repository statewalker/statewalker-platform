// The status bar and the activity bar: the items fragments put in the workbench's menus
// `system.workbench/statusbar` and `system.workbench/activitybar` (statewalker/statewalker-root#831
// N3c), each running its command as a menu item does.

import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ActivityBar, StatusBar } from "../../src/shell/workbench.js";

const item = (over: object) => ({ menu: "m", command: "c", title: "T", ...over });

it("draws the status bar's items at its start and end, those with `when` only for their views", () => {
  const run = vi.fn();
  const items = [
    item({ command: "a/new", title: "New note", align: "start" }),
    item({ command: "a/show", title: "Notes view", align: "end", when: ["notes"] }),
  ];
  const view = render(<StatusBar items={items} active="explorer" run={run} />);
  expect(screen.queryByRole("button", { name: "Notes view" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "New note" }));
  expect(run).toHaveBeenCalledWith(items[0]);
  view.rerender(<StatusBar items={items} active="notes" run={run} />);
  expect(screen.getByRole("button", { name: "Notes view" })).toBeTruthy();
});

it("draws the activity bar's items as icon buttons named by their titles", () => {
  const run = vi.fn();
  const items = [item({ command: "a/show", title: "Notes", icon: "sticky-note" })];
  render(<ActivityBar items={items} run={run} />);
  fireEvent.click(screen.getByRole("button", { name: "Notes" }));
  expect(run).toHaveBeenCalledWith(items[0]);
});
