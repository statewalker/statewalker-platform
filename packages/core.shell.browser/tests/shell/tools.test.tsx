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

it("a panel follows the file worked in, whether or not its editor has tools", () => {
  const tools = new Tools();
  const File = () => <p>{useWorkedFile(tools) ?? "none"}</p>;
  render(<File />);
  act(() => tools.inFront("editor:resource://w/a b.md#notes/rich-text", true));
  screen.getByText("resource://w/a b.md");
  act(() => tools.inFront("links", false)); // the panel itself, at the side
  screen.getByText("resource://w/a b.md");
  act(() => tools.inFront("settings", true));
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
