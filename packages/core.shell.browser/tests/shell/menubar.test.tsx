// The page's menu bar is shadcn's Menubar (statewalker-platform#289): a `menubar` named "Menu bar"
// whose menus are `menuitem` triggers sharing keyboard navigation, each opening its entries with
// their icons, key hints, separators and the page's own items.

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MenuBar, PageItems } from "../../src/shell/workbench.js";

const menus = [
  {
    id: "file",
    title: "File",
    items: [
      { command: "f/new", title: "New File…", key: "Ctrl+N", group: "a" },
      { command: "f/del", title: "Delete", group: "b", destructive: true },
    ],
  },
  { id: "view", title: "View", items: [{ command: "v/s", title: "Settings", key: "Ctrl+," }] },
];

it("draws the menus as a Menubar whose triggers open their entries and run them", async () => {
  const run = vi.fn();
  const page = vi.fn();
  render(
    <PageItems.Provider value={{ file: [{ label: "Upload", onSelect: page }] }}>
      <MenuBar menus={menus} run={run} />
    </PageItems.Provider>,
  );
  const bar = screen.getByRole("menubar", { name: "Menu bar" });
  expect(bar.getAttribute("data-slot")).toBe("menubar");
  const file = screen.getByRole("menuitem", { name: "File" });
  fireEvent.keyDown(file, { key: "Enter" });
  const menu = await screen.findByRole("menu");
  expect(menu.querySelector('[data-slot="menubar-shortcut"]')?.textContent).toBe("Ctrl+N");
  expect(menu.querySelectorAll('[data-slot="menubar-separator"]').length).toBe(2);
  expect(screen.getByRole("menuitem", { name: "Upload" })).toBeTruthy();
  fireEvent.click(screen.getByRole("menuitem", { name: /New File/ }));
  expect(run).toHaveBeenCalledWith(menus[0]?.items[0]);
});

it("hidden, one button opens every menu", async () => {
  const run = vi.fn();
  render(<MenuBar menus={menus} run={run} hidden />);
  expect(screen.queryByRole("menuitem", { name: "File" })).toBeNull();
  fireEvent.keyDown(screen.getByRole("menuitem", { name: "Menu" }), { key: "Enter" });
  const view = await screen.findByRole("menuitem", { name: "View" });
  fireEvent.keyDown(view, { key: "ArrowRight" });
  fireEvent.click(await screen.findByRole("menuitem", { name: /Settings/ }));
  expect(run).toHaveBeenCalledWith(menus[1]?.items[0]);
});

it("titles a menu's groups, and opens a submenu to run its entries", async () => {
  const run = vi.fn();
  const items = [
    { command: "v/dark", title: "Dark", group: "look" },
    { command: "v/lang", title: "Language", group: "look" },
    { command: "v/jobs", title: "Jobs", group: "activity" },
  ];
  const groups = [
    { id: "activity", title: "Activity" },
    { id: "look", title: "Appearance", submenu: true },
  ];
  render(<MenuBar menus={[{ id: "view", title: "Views", items, groups }]} run={run} />);
  fireEvent.keyDown(screen.getByRole("menuitem", { name: "Views" }), { key: "Enter" });
  const menu = await screen.findByRole("menu");
  expect(menu.textContent).toBe("ActivityJobsAppearance");
  const sub = screen.getByRole("menuitem", { name: "Appearance" });
  expect(sub.getAttribute("aria-haspopup")).toBe("menu");
  fireEvent.keyDown(sub, { key: "ArrowRight" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Language" }));
  expect(run).toHaveBeenCalledWith(items[1]);
});

it("while a file's text is written, Edit acts on the text, not on the files selected elsewhere", async () => {
  const run = vi.fn();
  const edit = {
    id: "edit",
    title: "Edit",
    items: [
      { command: "files/delete", title: "Delete", key: "Delete", destructive: true },
      { command: "x/replace", title: "Replace in Files…" },
    ],
  };
  const command = vi.fn(() => true);
  Object.assign(document, { execCommand: command });
  render(
    <>
      <MenuBar menus={[edit]} run={run} />
      <div data-panel="editor:resource://w/a.md" data-panel-id="editor:resource://w/a.md">
        <textarea aria-label="Text" />
      </div>
      <button type="button">Files</button>
    </>,
  );
  const open = () =>
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "Edit" }), { key: "Enter" });
  act(() => screen.getByRole("textbox").focus());
  open();
  await screen.findByRole("menuitem", { name: "Replace in Files…" });
  fireEvent.click(screen.getByRole("menuitem", { name: /^Delete/ }));
  await waitFor(() => expect(command).toHaveBeenCalledWith("delete"));
  expect(document.activeElement).toBe(screen.getByRole("textbox"));
  expect(run).not.toHaveBeenCalled();
  act(() => screen.getByRole("button", { name: "Files" }).focus());
  open();
  fireEvent.click(await screen.findByRole("menuitem", { name: /^Delete/ }));
  expect(run).toHaveBeenCalledWith(edit.items[0]);
});
