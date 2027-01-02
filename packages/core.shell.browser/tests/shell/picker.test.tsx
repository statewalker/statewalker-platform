// The page's picker: the commands (Ctrl+P) and what a client half lists, found by typing, chosen
// by the keyboard alone; its keys work while typing, except one the editor typed in has taken.

import type { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { found, openPicker } from "../../src/shell/picker.js";
import { fileOf, opened } from "../../src/shell/recent.js";
import { pageTools } from "../../src/shell/tools.js";
import { PageItems, Workbench } from "../../src/shell/workbench.js";

const model = {
  menus: {
    bar: [
      {
        id: "file",
        title: "File",
        items: [{ command: "f/new", title: "New File…", key: "Alt+N", args: { a: 1 } }],
      },
      { id: "view", title: "View", items: [{ command: "v/s", title: "Settings", key: "Ctrl+," }] },
    ],
  },
};

const run = vi.fn();
const openFile = vi.fn();

function workbench(over: Record<string, unknown> = {}) {
  const client = {
    model: () => ({ ...model, ...over }),
    run,
    subscribe: () => () => {},
    onChange: () => () => {},
    on: () => () => {},
  } as unknown as ClientStub;
  return render(
    <PageItems.Provider
      value={{ file: [{ label: "Open File…", hint: "Ctrl+O", onSelect: openFile }] }}
    >
      <input aria-label="field" />
      <Workbench
        {...({ client, surfaceId: "workbench", props: {} } as unknown as ComponentProps)}
      />
    </PageItems.Provider>,
  );
}

const input = () => screen.findByPlaceholderText("Find a command, a file, a chat…");
const options = () => screen.getAllByRole("option").map((o) => o.textContent);

// what cmdk asks of a browser and jsdom has not
beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  run.mockClear();
  openFile.mockClear();
  localStorage.clear();
});
afterEach(() => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  cleanup();
});

it("Ctrl+P lists the menu bar's commands with their keys, the page's too, while typing in a field", async () => {
  workbench();
  const field = screen.getByLabelText("field");
  field.focus();
  // the browser would print
  expect(fireEvent.keyDown(field, { key: "p", ctrlKey: true })).toBe(false);
  await input();
  await screen.findAllByRole("option");
  expect(options()).toEqual(["New File…FileAlt+N", "Open File…FileCtrl+O", "SettingsViewCtrl+,"]);
});

it("typing filters, and Enter runs the command with its arguments and closes", async () => {
  workbench();
  fireEvent.keyDown(document.body, { key: "p", metaKey: true });
  const box = await input();
  await screen.findAllByRole("option");
  fireEvent.change(box, { target: { value: "new" } });
  expect(options()).toEqual(["New File…FileAlt+N"]);
  fireEvent.keyDown(box, { key: "Enter" });
  expect(run).toHaveBeenCalledWith("workbench", {
    name: "run",
    context: expect.objectContaining({ command: "f/new", args: { a: 1 } }),
  });
  expect(screen.queryByPlaceholderText("Find a command, a file, a chat…")).toBeNull();
});

it("a key an editor has taken stays the editor's", () => {
  workbench();
  const field = screen.getByLabelText("field");
  field.addEventListener("keydown", (e) => e.preventDefault());
  fireEvent.keyDown(field, { key: "o", ctrlKey: true });
  expect(openFile).not.toHaveBeenCalled();
});

it("lists what the document worked in can do, and its own key wins over the page's", async () => {
  const bold = { id: "bold", label: "Bold", menu: "format", key: "Ctrl+O", run: vi.fn() };
  const off = { ...bold, id: "off", label: "Off", key: undefined, enabled: false };
  act(() => {
    pageTools.publish("editor:a", {}, [bold, off]);
    pageTools.inFront("editor:a", true);
  });
  workbench();
  fireEvent.keyDown(document.body, { key: "o", ctrlKey: true });
  expect(openFile).not.toHaveBeenCalled();
  expect(bold.run).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(document.body, { key: "p", ctrlKey: true });
  await screen.findAllByRole("option");
  expect(options()).toContain("BoldFormatCtrl+O");
  expect(options().some((o) => o?.startsWith("Off"))).toBe(false);
  act(() => pageTools.keep([]));
});

it("lists each thing a tool's value can be, and sets it", async () => {
  const set = vi.fn();
  const choices = [
    { id: "width", label: "Fit Width" },
    { id: "100", label: "100%" },
  ];
  const zoom = { type: "choice" as const, is: "100", choices, set };
  act(() => {
    pageTools.publish("editor:a", {}, [{ id: "zoom", label: "Zoom", menu: "view", value: zoom }]);
    pageTools.inFront("editor:a", true);
  });
  workbench();
  fireEvent.keyDown(document.body, { key: "p", ctrlKey: true });
  const box = await input();
  await screen.findAllByRole("option");
  fireEvent.change(box, { target: { value: "zoom fit" } });
  expect(options()[0]).toBe("Zoom: Fit WidthView");
  fireEvent.keyDown(box, { key: "Enter" });
  expect(set).toHaveBeenCalledExactlyOnceWith("width");
  act(() => pageTools.keep([]));
});

it("a page item's key works in a field; not while a dialog waits, nor does the browser's", () => {
  const { unmount } = workbench();
  fireEvent.keyDown(screen.getByLabelText("field"), { key: "o", ctrlKey: true });
  expect(openFile).toHaveBeenCalledTimes(1);
  unmount();
  workbench({ dialog: { id: "d", title: "Delete?" } });
  expect(fireEvent.keyDown(document.body, { key: "o", ctrlKey: true })).toBe(false);
  expect(openFile).toHaveBeenCalledTimes(1);
});

it("a key is the letter typed, not another layout's in its place; its place where no Latin letter is", () => {
  workbench();
  const field = screen.getByLabelText("field");
  // Dvorak: Ctrl+R, the browser's reload
  expect(fireEvent.keyDown(field, { key: "r", code: "KeyO", ctrlKey: true })).toBe(true);
  expect(openFile).not.toHaveBeenCalled();
  fireEvent.keyDown(field, { key: "щ", code: "KeyO", ctrlKey: true });
  expect(openFile).toHaveBeenCalledTimes(1);
});

it("says at the foot what a list leaves out", async () => {
  workbench();
  const title = ["x.files", "Files"] as const;
  act(() =>
    openPicker({
      title,
      placeholder: title,
      items: () => ({ items: [], note: ["x.more", "More"] }),
    }),
  );
  expect(await screen.findByText("More")).toBeTruthy();
});

it("what else is found by the text comes after the items, once the typing rests", async () => {
  workbench();
  const title = ["x.all", "All"] as const;
  const choose = { command: "open", args: { uri: "p" } };
  const more = vi.fn(async (query: string) =>
    query === "pl" ? [{ id: "found", label: "plan.md", detail: "File · notes", choose }] : [],
  );
  const items = () => [{ id: "a", label: "Play", choose: { command: "play" } }];
  act(() => openPicker({ title, placeholder: ["x.find", "Find"], items, more }));
  const box = await screen.findByPlaceholderText("Find");
  fireEvent.change(box, { target: { value: "p" } });
  fireEvent.change(box, { target: { value: "pl " } });
  expect(options()).toEqual(["Play"]);
  await screen.findByText("plan.md");
  expect(more.mock.calls).toEqual([["pl"]]);
  expect(options()).toEqual(["Play", "plan.mdFile · notes"]);
  // nothing by this text, and it says so once it knows
  fireEvent.change(box, { target: { value: "zzz" } });
  expect(await screen.findByText("Nothing found")).toBeTruthy();
  fireEvent.change(box, { target: { value: "pl" } });
  fireEvent.click(await screen.findByText("plan.md"));
  expect(run).toHaveBeenCalledWith("workbench", {
    name: "run",
    context: expect.objectContaining(choose),
  });
});

it("shows what a client half lists, and why it could not", async () => {
  workbench();
  const title = ["x.files", "Files"] as const;
  const placeholder = ["x.find", "Find a file"] as const;
  act(() =>
    openPicker({
      title,
      placeholder,
      items: async () => [
        { id: "a", label: "a.md", detail: "docs", choose: { command: "open", args: { uri: "a" } } },
      ],
    }),
  );
  fireEvent.click(await screen.findByRole("option", { name: /a\.md/ }));
  expect(run).toHaveBeenCalledWith("workbench", {
    name: "run",
    context: expect.objectContaining({ command: "open", args: { uri: "a" } }),
  });
  act(() => openPicker({ title, placeholder, items: () => Promise.reject(new Error("offline")) }));
  expect(await screen.findByText("offline")).toBeTruthy();
});

it("finds by every word, accents and case aside, a name starting with it first", () => {
  const item = (label: string, detail = "") => ({ id: label, label, detail, choose() {} });
  const items = [
    item("my-notes.md"),
    item("Été.md", "notes"),
    item("keynotes.md"),
    item("Notes.md"),
  ];
  const names = (q: string) => found(items, q).map((i) => i.label);
  expect(names("")).toEqual(items.map((i) => i.label));
  expect(names("notes")).toEqual(["Notes.md", "my-notes.md", "keynotes.md", "Été.md"]);
  expect(names("ete NOTES")).toEqual(["Été.md"]);
  expect(names("zzz")).toEqual([]);
  // by other words too, one that is meant before a name that holds it (statewalker-platform#1040)
  const views = [item("PeerShare Invite"), { ...item("Team"), words: ["invite", "people"] }];
  expect(found(views, "invite").map((i) => i.label)).toEqual(["Team", "PeerShare Invite"]);
  expect(found(views, "peop").map((i) => i.label)).toEqual(["Team"]);
  // the name itself first; what makes or deletes something never before a name that holds it
  // (statewalker-platform#1162)
  const acting = (label: string, ...words: string[]) => ({ ...item(label), words, acts: true });
  const commands = [acting("Daily Note", "diary"), acting("Delete", "trash"), item("Trash")];
  const files = [item("old diary.md"), item("diary.md"), item("plan.md", "the diary's folder")];
  const all = (q: string, more = files) => found(commands, q, more).map((i) => i.label);
  expect(all("trash", [])).toEqual(["Trash", "Delete"]);
  expect(all("diary")).toEqual(["diary.md", "old diary.md", "Daily Note", "plan.md"]);
  expect(all("diary", [])).toEqual(["Daily Note"]);
});

it("Enter takes the best one, also when it is found last, until another is chosen", async () => {
  const chosen = vi.fn();
  const item = (label: string, more = {}) => ({
    id: label,
    label,
    choose: () => chosen(label),
    ...more,
  });
  const title = ["x.files", "Files"] as const;
  const shown = () =>
    act(() =>
      openPicker({
        title,
        placeholder: title,
        items: () => [item("Daily Note", { words: ["diary"], acts: true })],
        more: async () => [item("diary.md")],
      }),
    );
  workbench();
  for (const arrow of [false, true]) {
    shown();
    const box = await screen.findByPlaceholderText("Files");
    fireEvent.change(box, { target: { value: "diary" } });
    await screen.findByRole("option", { name: /diary\.md/ });
    await waitFor(() =>
      expect(screen.getByRole("option", { selected: true }).textContent).toBe("diary.md"),
    );
    if (arrow) fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Enter" });
  }
  expect(chosen.mock.calls).toEqual([["diary.md"], ["Daily Note"]]);
});

it("remembers the files last opened, the last one first, per runtime", () => {
  expect(fileOf("editor:resource://notes/docs/a b.md#system.files/text-editor")).toBe(
    "resource://notes/docs/a b.md",
  );
  expect(fileOf("explorer")).toBeUndefined();
  for (const uri of ["a", "b", "a"]) opened.add("alice/x", uri);
  expect(opened.load("alice/x")).toEqual(["a", "b"]);
  expect(opened.load("alice/y")).toEqual([]);
});

it("lists and runs the commands no menu of the bar has", async () => {
  const commands = [{ command: "x/refresh", title: "Refresh" }];
  workbench({ menus: { ...model.menus, commands } });
  expect(screen.queryByRole("menuitem", { name: /Commands/ })).toBeNull();
  fireEvent.keyDown(document.body, { key: "p", ctrlKey: true });
  const box = await input();
  fireEvent.change(box, { target: { value: "refr" } });
  expect(options()).toEqual(["Refresh"]);
  fireEvent.keyDown(box, { key: "Enter" });
  expect(run).toHaveBeenCalledWith("workbench", {
    name: "run",
    context: expect.objectContaining({ command: "x/refresh" }),
  });
});

it("the key of an item about the view in front works while typing, and passes that view", () => {
  const items = [{ command: "h/view", title: "Help", key: "F1", page: "view" }];
  workbench({ menus: { bar: [{ id: "help", title: "Help", items }] } });
  const field = screen.getByLabelText("field");
  act(() => pageTools.inFront("notes", true));
  // the browser would open its own help
  expect(fireEvent.keyDown(field, { key: "F1" })).toBe(false);
  expect(run).toHaveBeenLastCalledWith("workbench", {
    name: "run",
    context: expect.objectContaining({ command: "h/view", args: { view: "notes" } }),
  });
});

it("an item for the day passes the one it is here", () => {
  vi.useFakeTimers({ now: new Date(2026, 0, 5, 23, 59), toFake: ["Date"] });
  const items = [{ command: "n/day", title: "Today", key: "F4", page: "today" }];
  workbench({ menus: { bar: [{ id: "file", title: "File", items }] } });
  fireEvent.keyDown(document.body, { key: "F4" });
  vi.useRealTimers();
  expect(run).toHaveBeenLastCalledWith("workbench", {
    name: "run",
    context: expect.objectContaining({ command: "n/day", args: { date: "2026-01-05" } }),
  });
});

it("a floating window leaves the page its keys, a dialog does not", () => {
  const items = [{ command: "h/view", title: "Help", key: "F1", page: "view" }];
  workbench({ menus: { bar: [{ id: "help", title: "Help", items }] } });
  const over = document.body.appendChild(document.createElement("div"));
  over.setAttribute("role", "dialog");
  fireEvent.keyDown(document.body, { key: "F1" });
  fireEvent.keyDown(document.body, { key: "o", ctrlKey: true });
  expect(run).not.toHaveBeenCalled();
  expect(openFile).not.toHaveBeenCalled();
  over.setAttribute("aria-modal", "false"); // as DockView draws it
  fireEvent.keyDown(document.body, { key: "F1" });
  fireEvent.keyDown(document.body, { key: "o", ctrlKey: true });
  over.remove();
  expect(run).toHaveBeenCalledTimes(1);
  expect(openFile).toHaveBeenCalledTimes(1);
});
