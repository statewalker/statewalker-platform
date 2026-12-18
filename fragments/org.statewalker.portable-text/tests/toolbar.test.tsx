// @vitest-environment jsdom
// The editor's toolbar on the kit's Toolbar (statewalker-platform#208): a toolbar named
// Formatting, its groups apart by separators, plain buttons (undo, redo, inserts) and toggles
// (marks, lists, quote, link) with aria-pressed, one tab stop and the arrow keys between them.

import { EditorProvider, PortableTextEditable } from "@portabletext/editor";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { schemaDefinition } from "../client/schema.js";
import { Toolbar } from "../client/toolbar.js";

afterEach(cleanup);

function Editor() {
  return (
    <EditorProvider initialConfig={{ schemaDefinition }}>
      <Toolbar />
      <PortableTextEditable />
    </EditorProvider>
  );
}

it("is the kit's Toolbar: groups, separators, buttons and toggles with their data-slot", async () => {
  render(<Editor />);
  const bar = await screen.findByRole("toolbar", { name: "Formatting" });
  expect(bar.getAttribute("data-slot")).toBe("toolbar");
  expect(bar.querySelectorAll("[data-slot=toolbar-group]").length).toBeGreaterThanOrEqual(4);
  expect(bar.querySelectorAll("[data-slot=toolbar-separator]")).toHaveLength(4);
  const undo = within(bar).getByRole("button", { name: "Undo" });
  expect(undo.getAttribute("data-slot")).toBe("toolbar-button");
  const bold = within(bar).getByRole("button", { name: "Bold" });
  expect(bold.getAttribute("data-slot")).toBe("toolbar-toggle");
  expect(bold.getAttribute("aria-pressed")).toBe("false");
  expect(bold.getAttribute("data-testid")).toBe("pt-strong");
  expect(within(bar).getByTestId("pt-style").getAttribute("data-slot")).toBe("toolbar-button");
  for (const el of bar.querySelectorAll("button"))
    expect(el.getAttribute("data-slot")).toMatch(/^toolbar-/);
});

it("has one tab stop and moves with the arrow keys", async () => {
  render(<Editor />);
  const bar = await screen.findByRole("toolbar", { name: "Formatting" });
  const buttons = [...bar.querySelectorAll<HTMLButtonElement>("button")];
  expect(buttons.filter((b) => b.tabIndex === 0)).toHaveLength(0);
  act(() => bar.focus());
  const first = document.activeElement as HTMLElement;
  expect(buttons).toContain(first);
  expect(buttons.filter((b) => b.tabIndex === 0)).toEqual([first]);
  fireEvent.keyDown(first, { key: "End" });
  await act(() => new Promise((done) => setTimeout(done, 0)));
  expect(document.activeElement).not.toBe(first);
  expect(buttons).toContain(document.activeElement);
});
