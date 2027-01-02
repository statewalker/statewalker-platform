// The tools of the document worked in: they come with it and go with it, in the toolbox and in the
// menu bar, and a key pressed in a document is for the document.

import type { EditorTool } from "@statewalker/core.sdk/client";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Toolbox } from "../../src/shell/toolbox.js";
import {
  keyOwner,
  pageTools,
  ToolControls,
  Tools,
  useDocument,
  useWorkedFile,
} from "../../src/shell/tools.js";
import { MenuBar } from "../../src/shell/workbench.js";

afterEach(() => {
  cleanup();
  act(() => pageTools.keep([]));
});

const tool = (id: string, more: Partial<EditorTool> = {}): EditorTool => ({
  id,
  label: [`tools.${id}`, id],
  run: vi.fn(),
  ...more,
});

it("each panel's toolbox shows its own document's tools, and none without any", () => {
  const tools = new Tools();
  const undo = tool("undo", { enabled: false });
  const bold = tool("bold", { key: "Ctrl+B" });
  render(
    <>
      <Toolbox panelId="note" tools={tools} />
      <Toolbox panelId="code" tools={tools} />
    </>,
  );
  const names = (panel: string) =>
    [...document.querySelectorAll(`[data-toolbox="${panel}"] button`)].map((b) =>
      b.getAttribute("aria-label"),
    );
  expect(document.querySelector("[data-toolbox]")).toBeNull();
  act(() => {
    tools.publish("note", {}, [bold, tool("save", { menu: "file", menuOnly: true })]);
    tools.publish("code", {}, [undo]);
    tools.inFront("note", true);
  });
  expect([names("note"), names("code")]).toEqual([["bold"], ["undo"]]);
  fireEvent.click(screen.getByRole("button", { name: "bold" }));
  expect(bold.run).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "undo" }).hasAttribute("disabled")).toBe(true);
  // the menu bar's are those of the one worked in, wherever the front goes at the side
  act(() => tools.inFront("files", false));
  expect(tools.current()?.panelId).toBe("note");
  act(() => tools.keep(["note"]));
  expect(document.querySelector('[data-toolbox="code"]')).toBeNull();
});

it("tools without room are in the toolbox's menu", async () => {
  const tools = new Tools();
  const box = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
  const button = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(28);
  tools.publish("note", {}, [
    tool("a"),
    tool("b"),
    tool("c", { menu: "view" }),
    tool("d", { enabled: false }),
    tool("e"),
  ]);
  render(<Toolbox panelId="note" tools={tools} />);
  box.mockRestore();
  button.mockRestore();
  expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
    "a",
    "More Tools",
    "c",
  ]);
  fireEvent.click(screen.getByRole("button", { name: "More Tools" }));
  const entries = await screen.findAllByRole("menuitem");
  expect(entries.map((e) => [e.textContent, e.getAttribute("aria-disabled")])).toEqual([
    ["b", null],
    ["d", "true"],
    ["e", null],
  ]);
});

const zoomTool = (set = vi.fn()) =>
  tool("zoom", {
    label: "Zoom",
    menu: "view",
    run: undefined,
    value: {
      type: "choice",
      is: "50",
      choices: [
        { id: "50", label: "50%" },
        { id: "fit", label: "Fit Width" },
      ],
      set,
    },
  });

it("draws a tool's value: a choice, a number held between its bounds, a text", () => {
  const tools = new Tools();
  const [zoom, page] = [vi.fn(), vi.fn()];
  const number = (is?: number) =>
    tool("page", { label: "Page", value: { type: "number", is, min: 1, max: 12, set: page } });
  const by = {};
  tools.publish("doc", by, [
    zoomTool(zoom),
    number(3),
    tool("saved", { label: "Changes", value: { type: "text", is: "Saved" } }),
  ]);
  render(<Toolbox panelId="doc" tools={tools} />);
  const select = screen.getByRole("combobox", { name: "Zoom" });
  expect((select as HTMLSelectElement).value).toBe("50");
  fireEvent.change(select, { target: { value: "fit" } });
  expect(zoom).toHaveBeenCalledWith("fit");
  const field = screen.getByRole("textbox", { name: "Page" }) as HTMLInputElement;
  expect([field.value, field.parentElement?.textContent]).toEqual(["3", "/ 12"]);
  fireEvent.change(field, { target: { value: "99" } });
  fireEvent.keyDown(field, { key: "Enter" });
  expect(page).toHaveBeenLastCalledWith(12);
  fireEvent.change(field, { target: { value: "x" } });
  fireEvent.blur(field);
  expect(page).toHaveBeenCalledTimes(1);
  expect(field.value).toBe("3");
  expect(screen.getByRole("status").textContent).toBe("Saved");
  act(() => tools.publish("doc", by, [number()]));
  expect(screen.getByRole("textbox", { name: "Page" }).hasAttribute("disabled")).toBe(true);
});

it("without room a choice goes to the menu as a submenu, a number never", async () => {
  const tools = new Tools();
  const set = vi.fn();
  const box = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(66);
  const button = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(28);
  tools.publish("doc", {}, [
    tool("a"),
    { ...zoomTool(set), menu: "format" },
    tool("page", {
      label: "Page",
      menu: "view",
      value: { type: "number", is: 1, min: 1, max: 2, set },
    }),
    tool("in", { menu: "view" }),
  ]);
  render(<Toolbox panelId="doc" tools={tools} />);
  box.mockRestore();
  button.mockRestore();
  screen.getByRole("textbox", { name: "Page" });
  expect(screen.queryByRole("combobox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "More Tools" }));
  expect((await screen.findAllByRole("menuitem")).map((e) => e.textContent)).toEqual([
    "a",
    "Zoom",
    "in",
  ]);
  fireEvent.keyDown(screen.getByRole("menuitem", { name: "Zoom" }), { key: "ArrowRight" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Fit Width" }));
  expect(set).toHaveBeenCalledWith("fit");
});

it("the arrows beside a field leave the toolbox together", () => {
  const tools = new Tools();
  const box = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(130);
  const button = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(28);
  const view = { menu: "view", group: "pages" };
  tools.publish("doc", {}, [
    tool("strip", { menu: "view", group: "strip" }),
    tool("previous", view),
    tool("page", { ...view, value: { type: "number", is: 2, min: 1, max: 3, set: vi.fn() } }),
    tool("next", view),
    tool("save"),
  ]);
  render(<Toolbox panelId="doc" tools={tools} />);
  box.mockRestore();
  button.mockRestore();
  // there is room for one arrow
  expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
    "More Tools",
    "strip",
  ]);
});

it("a choice is a submenu of its menu, a number is in no menu", async () => {
  const menus = [{ id: "view", title: "View", items: [] }];
  const set = vi.fn();
  const page = tool("page", {
    menu: "view",
    value: { type: "number", is: 1, min: 1, max: 2, set },
  });
  render(<MenuBar menus={menus} tools={[zoomTool(set), page]} run={vi.fn()} />);
  fireEvent.keyDown(screen.getByRole("menuitem", { name: "View" }), { key: "Enter" });
  expect(screen.queryByRole("menuitem", { name: "page" })).toBeNull();
  fireEvent.keyDown(await screen.findByRole("menuitem", { name: "Zoom" }), { key: "ArrowRight" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Fit Width" }));
  expect(set).toHaveBeenCalledWith("fit");
});

it("a panel follows the file worked in, whether or not its editor has tools", () => {
  const tools = new Tools();
  const File = () => <p>{useWorkedFile(tools) ?? "none"}</p>;
  render(<File />);
  act(() => tools.inFront("editor:resource://w/a b.md#notes/rich-text", true));
  screen.getByText("resource://w/a b.md");
  act(() => tools.inFront("links", false)); // the panel itself, at the side
  screen.getByText("resource://w/a b.md");
  // one that has tools of its own, as the notes (statewalker-platform#1165)
  tools.publish("notes", {}, [tool("save")]);
  act(() => tools.inFront("notes", false));
  expect(tools.current()?.panelId).toBe("notes");
  screen.getByText("resource://w/a b.md");
  act(() => tools.inFront("settings", true));
  screen.getByText("none");
  act(() => tools.inFront("editor:resource://w/a b.md#notes/rich-text", true));
  act(() => tools.keep(["notes"]));
  screen.getByText("none");
});

it("a view's own controls are drawn in its panel's toolbox, whichever is worked in", () => {
  function Viewer({ id }: { id: string }) {
    useDocument(id, {});
    return <ToolControls surfaceId={id}>controls of {id}</ToolControls>;
  }
  const boxes = (
    <>
      <Toolbox panelId="a" />
      <Toolbox panelId="b" />
    </>
  );
  const view = render(
    <>
      {boxes}
      <Viewer id="a" />
      <Viewer id="b" />
    </>,
  );
  const shown = () => [...document.querySelectorAll("[data-toolbox]")].map((e) => e.textContent);
  act(() => pageTools.inFront("a", true));
  expect(shown()).toEqual(["controls of a", "controls of b"]);
  view.rerender(boxes);
  expect(shown()).toEqual([]);
});

it("a side panel's own tools show while it is in front, then the document's again", () => {
  const tools = new Tools();
  const document = [tool("save")];
  const panel = [tool("commit", { key: "Ctrl+Enter" })];
  const by = {};
  tools.publish("editor", {}, document);
  tools.publishPanel("git", by, panel);
  // (as the toolbox hears of it)
  let shown: () => readonly EditorTool[] | undefined = () => undefined;
  tools.subscribe(() => {
    const value = tools.current()?.value;
    shown = () => value;
  });
  tools.inFront("editor", true);
  expect(shown()).toBe(document);
  tools.inFront("git", false);
  expect(shown()).toBe(panel);
  // the document worked in stays the one that panels follow, and the keys are the panel's
  expect(tools.followed()).toBe("editor");
  expect(tools.has("git")).toBe(true);
  tools.inFront("explorer", false);
  expect(shown()).toBe(document);
  tools.inFront("git", false);
  tools.retire(by);
  expect(shown()).toBe(document);
});

it("the Edit menu always has Undo and Redo; an editor brings its own menus", () => {
  const menus = [
    { id: "file", title: "File", items: [{ title: "New", command: "new" }] },
    {
      id: "edit",
      title: "Edit",
      items: [{ title: "Cut", command: "cut", group: "clipboard" }],
      groups: [{ id: "undo" }, { id: "clipboard" }],
    },
    { id: "view", title: "View", items: [{ title: "Files", command: "files" }] },
  ];
  const open = (name: string) =>
    fireEvent.keyDown(screen.getByRole("menuitem", { name }), { key: "Enter" });
  const items = () =>
    screen
      .getAllByRole("menuitem")
      .filter((e) => e.closest("[role=menu]"))
      .map((e) => `${e.textContent}${e.getAttribute("aria-disabled") ? " (off)" : ""}`);
  const view = render(<MenuBar menus={menus} run={vi.fn()} />);
  open("Edit");
  expect(items()).toEqual(["UndoCtrl+Z (off)", "RedoCtrl+Shift+Z (off)", "Cut"]);
  view.unmount();
  const undo = tool("undo", { menu: "edit" });
  const tools = [undo, tool("bold", { menu: "format" })];
  render(<MenuBar menus={menus} tools={tools} run={vi.fn()} />);
  expect(screen.getAllByRole("menuitem").map((e) => e.textContent)).toEqual([
    "File",
    "Edit",
    "Format",
    "View",
  ]);
  open("Edit");
  fireEvent.click(screen.getByRole("menuitem", { name: "undo" }));
  expect(undo.run).toHaveBeenCalledTimes(1);
});

it("a key pressed in a document is the document's, but in a field it is the field's", () => {
  const tools = new Tools();
  const clear = tool("clear", { key: "Delete" });
  tools.publish("sheet", {}, [clear]);
  tools.publish("other", {}, []);
  tools.inFront("sheet", true);
  render(
    <>
      <div data-panel="sheet">
        <button type="button">cell</button>
        <input aria-label="field" />
      </div>
      <div data-panel="other">other</div>
      <div data-panel="files">files</div>
      <div data-panel="editor:resource://a.png">picture</div>
      <p>around the views</p>
    </>,
  );
  const owner = (at: Element) => {
    let found: ReturnType<typeof keyOwner> | undefined;
    const hear = (e: KeyboardEvent) => {
      found = keyOwner(e, tools);
    };
    addEventListener("keydown", hear);
    fireEvent.keyDown(at, { key: "Delete" });
    removeEventListener("keydown", hear);
    return found;
  };
  expect(owner(screen.getByText("cell"))).toEqual({ document: true, tool: clear });
  expect(owner(screen.getByLabelText("field"))).toEqual({ document: true, tool: undefined });
  expect(owner(screen.getByText("other"))).toEqual({ document: true, tool: undefined });
  expect(owner(screen.getByText("files"))).toEqual({ document: false, tool: undefined });
  // a viewer that gives no tools
  expect(owner(screen.getByText("picture"))).toEqual({ document: true, tool: undefined });
  // the focus a click on plain text leaves is outside the views: the one in front has the key
  const around = screen.getByText("around the views");
  expect(owner(around)).toEqual({ document: true, tool: clear });
  tools.inFront("files", false);
  expect(owner(around)).toEqual({ document: false, tool: undefined });
  tools.inFront("editor:resource://a.png", true);
  expect(owner(around)).toEqual({ document: true, tool: undefined });
  tools.keep(["files"]);
  expect(owner(around)).toEqual({ document: false, tool: undefined });
});

it("a view's own controls have no box of their own, so they wrap in the tools' row", () => {
  const tools = new Tools();
  render(<Toolbox panelId="note" tools={tools} />);
  act(() => {
    tools.publish("note", {}, [tool("bold")]);
    tools.inFront("note", true);
  });
  const slot = tools.slot("note") as HTMLElement;
  expect(slot.parentElement?.hasAttribute("data-toolbox")).toBe(true);
  expect(slot.classList.contains("contents")).toBe(true);
});
