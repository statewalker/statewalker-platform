// @vitest-environment jsdom
// PORTED from fragments/org.statewalker.notes/tests/client.test.tsx (statewalker/statewalker-root#961):
// the client half registers NoteEditor; the notes view's tab (title, icon) is now the view type's.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { ClientStub } from "@statewalker/webrun-views";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { surfaces } from "../../../shim/index.ts";
import { activate, NoteEditor } from "../client/client.tsx";
import { NOTES_TYPE } from "../src/api.ts";
import fragment from "../src/index.ts";

it("is the client half the fragment declares, and in the package", () => {
  const source = fragment.client?.source ?? "";
  expect(source).toBe("../client/client.tsx");
  expect(existsSync(join(import.meta.dirname, "../src", source))).toBe(true);
});

it("registers NoteEditor; the notes view's tab is its view type's: a title, an icon", () => {
  const component = vi.fn();
  const surface = vi.fn();
  activate({ define: vi.fn(), component, surface } as never);
  expect(component).toHaveBeenCalledWith("NoteEditor", NoteEditor);
  expect(surface).not.toHaveBeenCalled();
  fragment.contributes?.({} as never);
  expect(surfaces.get(NOTES_TYPE)).toEqual({ title: "Notes", icon: "notebook-pen" });
});

it("adds what is written with its button, then empties itself", async () => {
  const client = new ClientStub("test");
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const props = { client, surfaceId: "notes", props: {}, node: {} } as never;
  render(<NoteEditor {...(props as Parameters<typeof NoteEditor>[0])} />);
  const editor = document.querySelector(".cm-content") as HTMLElement;
  expect(editor).toBeTruthy();
  const add = screen.getByRole("button", { name: "Add" });
  // nothing written: nothing to add
  expect((add as HTMLButtonElement).disabled).toBe(true);
  // typed: CodeMirror takes it through its view
  const { EditorView } = await import("@codemirror/view");
  const view = EditorView.findFromDOM(document.querySelector(".cm-editor") as HTMLElement);
  await act(async () => view?.dispatch({ changes: { from: 0, insert: "buy bread" } }));
  fireEvent.click(add);
  expect(run).toHaveBeenCalledWith("notes", { name: "add", context: { text: "buy bread" } });
  expect(view?.state.doc.toString()).toBe("");
});
