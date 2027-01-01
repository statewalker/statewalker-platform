// The Properties panel: the values of the document worked in, each in a field.

import type { DocumentProperties, EditorTool } from "@statewalker/core.sdk/client";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PagesProperties } from "../../src/shell/document-properties.js";
import { PropertiesPanel } from "../../src/shell/properties-panel.js";
import { Tools } from "../../src/shell/tools.js";

afterEach(cleanup);

const shown = () => {
  const [tools, properties] = [new Tools(), new PagesProperties()];
  render(<PropertiesPanel tools={tools} properties={properties} />);
  const show = (panel: string, of: EditorTool[], told?: DocumentProperties) =>
    act(() => {
      tools.publish(panel, {}, of);
      if (told) properties.publish(panel, {}, told);
      tools.inFront(panel, true);
      properties.inFront(panel, true);
    });
  return { show };
};

it("says so when there is nothing to show", () => {
  const { show } = shown();
  screen.getByText(/No properties to show/);
  show("picture", []);
  screen.getByText(/No properties to show/);
});

it("has a field for each kind of value, and adds and removes where there can be any", () => {
  const { show } = shown();
  const set = { title: vi.fn(), tags: vi.fn(), done: vi.fn(), width: vi.fn(), line: vi.fn() };
  const [add, remove] = [vi.fn(), vi.fn()];
  const choices = [
    { id: "solid", label: "Solid" },
    { id: "dashed", label: "Dashed" },
  ];
  show("note", [], {
    of: "Note",
    fields: [
      { id: "title", label: "title", value: { type: "text", is: "Plan", set: set.title } },
      { id: "tags", label: "tags", value: { type: "list", is: ["a", "b"], set: set.tags } },
      { id: "done", label: "done", pressed: false, run: set.done },
      {
        id: "width",
        label: "width",
        value: { type: "number", is: 3, min: 1, max: 9, set: set.width },
      },
      { id: "line", label: "line", value: { type: "choice", is: "solid", choices, set: set.line } },
      { id: "made", label: "made", value: { type: "text", is: "by hand" } },
    ],
    add,
    remove,
  });
  const title = screen.getByRole("textbox", { name: "title" });
  fireEvent.change(title, { target: { value: "Plans" } });
  expect(set.title).not.toHaveBeenCalled();
  fireEvent.keyDown(title, { key: "Enter" });
  expect(set.title).toHaveBeenCalledWith("Plans");
  fireEvent.click(screen.getByRole("button", { name: "Remove a" }));
  expect(set.tags).toHaveBeenLastCalledWith(["b"]);
  const word = screen.getByRole("textbox", { name: "Add to tags" });
  for (const typed of ["b", "c"]) {
    fireEvent.change(word, { target: { value: typed } });
    fireEvent.keyDown(word, { key: "Enter" });
  }
  expect(set.tags).toHaveBeenCalledTimes(2);
  expect(set.tags).toHaveBeenLastCalledWith(["a", "b", "c"]);
  fireEvent.click(screen.getByRole("checkbox", { name: "done" }));
  expect(set.done).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByRole("combobox", { name: "line" }), { target: { value: "dashed" } });
  expect(set.line).toHaveBeenCalledWith("dashed");
  screen.getByText("by hand");
  const more = screen.getByRole("textbox", { name: "Add Property" });
  fireEvent.change(more, { target: { value: " author " } });
  fireEvent.keyDown(more, { key: "Enter" });
  expect(add).toHaveBeenCalledWith("author");
  fireEvent.click(screen.getByRole("button", { name: "Remove width" }));
  expect(remove).toHaveBeenCalledWith("width");
});

it("follows the document worked in; one without properties has the tools of its paragraph", () => {
  const { show } = shown();
  show("note", [], { of: "Note", fields: [] });
  screen.getByRole("heading", { name: "Note" });
  show("letter", [
    { id: "bold", label: "Bold", atSelection: true, run: vi.fn() },
    { id: "save", label: "Save", run: vi.fn() },
  ]);
  expect(screen.queryByRole("heading")).toBeNull();
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Bold"]);
});
