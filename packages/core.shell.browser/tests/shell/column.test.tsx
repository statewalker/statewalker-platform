// The assistant's page (statewalker/statewalker-root#1212): how it is arranged, its greeting, and the
// column of names at its start, open and folded to its icons.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ColumnRows, NamesColumn, useInColumn } from "../../src/shell/column.js";
import { column, pageFrame, pageGreeting, setFrame } from "../../src/shell/frame.js";

afterEach(() => {
  cleanup();
  setFrame();
});
beforeEach(() => localStorage.clear());

const Listed = () => <p>{useInColumn() ? "names" : "a view"}</p>;
const rows = (onClick = vi.fn()) => ({
  start: [{ id: "start", title: "New Chat", icon: "square-pen", onClick }],
  views: [{ id: "files", title: "Explorer", icon: "files", pressed: true, onClick }],
  foot: [{ id: "settings", title: "Settings", icon: "settings", onClick }],
  person: { name: "alice", onClick },
});

it("is the workbench unless the application says otherwise, and marks the page", () => {
  setFrame(undefined);
  expect(pageFrame()).toBe("workbench");
  expect(document.documentElement.hasAttribute("data-sw-frame")).toBe(false);
  setFrame("assistant");
  expect(pageFrame()).toBe("assistant");
  expect(document.documentElement.getAttribute("data-sw-frame")).toBe("assistant");
});

it("greets in the page's language, else in English, else in the first there is", () => {
  setFrame("assistant");
  expect(pageGreeting("fr")).toBeUndefined();
  setFrame("assistant", "Hello");
  expect(pageGreeting("fr")).toBe("Hello");
  setFrame("assistant", { en: "Hello", fr: "Bonjour" });
  expect([pageGreeting("fr"), pageGreeting("fr-CA"), pageGreeting("de")]).toEqual([
    "Bonjour",
    "Bonjour",
    "Hello",
  ]);
  setFrame("assistant", { de: "Hallo" });
  expect(pageGreeting("fr")).toBe("Hallo");
});

it("names what one starts with, the views, the lists and the person; folded, keeps the icons", () => {
  const onClick = vi.fn();
  const toggle = vi.fn();
  const draw = (open: boolean) => (
    <NamesColumn label="Views" brand="Acme" open={open} toggle={toggle} {...rows(onClick)}>
      <Listed />
    </NamesColumn>
  );
  const { rerender } = render(draw(true));
  expect(screen.getByRole("navigation", { name: "Views" })).toBeTruthy();
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
    "",
    "New Chat",
    "Explorer",
    "Settings",
    "Aalice",
  ]);
  expect(screen.getByText("Acme")).toBeTruthy();
  expect(screen.getByText("names")).toBeTruthy(); // the list knows where it is drawn
  expect(screen.getByRole("button", { name: "Explorer" }).getAttribute("aria-pressed")).toBe(
    "true",
  );
  fireEvent.click(screen.getByRole("button", { name: "New Chat" }));
  expect(onClick).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Fold the Column" }));
  expect(toggle).toHaveBeenCalledTimes(1);

  rerender(draw(false));
  // each button keeps its name for a screen reader, and shows it when pointed at
  for (const name of ["Unfold the Column", "New Chat", "Explorer", "Settings", "alice"])
    expect(screen.getByRole("button", { name }).title).toBe(name);
  expect(screen.queryByText("names")).toBeNull();
  expect(screen.queryByText("Acme")).toBeNull();
});

it("opens a view's menu where one points, or under the row from the keyboard", () => {
  const onMenu = vi.fn();
  const all = rows();
  render(<ColumnRows {...all} views={[{ ...all.views[0], onMenu } as never]} />);
  const row = screen.getByRole("button", { name: "Explorer" });
  fireEvent.contextMenu(row, { clientX: 5, clientY: 7 });
  fireEvent.contextMenu(row);
  expect(onMenu.mock.calls).toEqual([[{ x: 5, y: 7 }], [{ x: 0, y: 0 }]]);
});

it("remembers in this browser whether it is folded", () => {
  const heard = vi.fn();
  const off = column.subscribe(heard);
  expect(column.isOpen()).toBe(true);
  column.toggle();
  expect(localStorage.getItem("statewalker.column")).toBe("folded");
  column.set(false);
  expect(heard).toHaveBeenCalledTimes(1);
  column.toggle();
  expect(localStorage.getItem("statewalker.column")).toBe("open");
  off();
});
