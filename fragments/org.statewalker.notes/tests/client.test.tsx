// @vitest-environment jsdom
// The notes fragment's client half (statewalker/statewalker-root#831, N11): a component of its own,
// NoteEditor (CodeMirror), registered into the page's renderer; the view's tab is its view type's.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { ClientStub } from "@statewalker/webrun-views";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { activate, NoteEditor, start } from "../client/client.js";
import { LinksOf } from "../client/links.js";
import { ListLinks, ListMentions, NOTES_TYPE } from "../src/api.js";
import fragment from "../src/index.js";

const opened = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@statewalker/core.shell.browser", async (real) => ({
  ...(await real<object>()),
  openFile: opened,
}));

it("is the client half the fragment declares, and in the package", () => {
  const source = fragment.client?.source ?? "";
  expect(source).toBe("../client/client.tsx");
  expect(existsSync(join(import.meta.dirname, "../src", source))).toBe(true);
});

it("registers NoteEditor, and leaves the notes view's tab to its view type", () => {
  const component = vi.fn();
  const surface = vi.fn();
  activate({ define: vi.fn(), component, surface } as never);
  expect(component).toHaveBeenCalledWith("NoteEditor", NoteEditor);
  expect(surface).not.toHaveBeenCalled();
});

it("the notes view's type gives its tab's title and icon", () => {
  const type = fragment.contributes?.find((c) => c.kind === "viewType" && c.type === NOTES_TYPE);
  expect(type).toMatchObject({ title: "Notes", icon: "notebook-pen" });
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

it("the Links panel shows the links of the note worked in, and opens one", async () => {
  const client = new ClientStub("test");
  const answers: Record<string, unknown> = {
    [ListLinks.id]: {
      backlinks: [{ uri: "resource://w/My%231.md", line: 3, text: "see [a](a.md)" }],
      links: [
        { href: "b.md", uri: "resource://w/b.md", line: 1, text: "", exists: true },
        { href: "no.md", uri: "resource://w/no.md", line: 1, text: "", exists: false },
      ],
    },
    [ListMentions.id]: { mentions: [], more: true },
  };
  const run = vi.fn(async (id: string) => answers[id]);
  start({ run } as never);
  const panel = (file?: string) => <LinksOf client={client} surfaceId="links" file={file} />;
  const { rerender } = render(panel());
  screen.getByText("Open a Markdown note to see what links to it.");
  const uri = "resource://w/a.md";
  rerender(panel(uri));
  await screen.findByText("My#1");
  screen.getByText("see [a](a.md)");
  screen.getByText("Not found");
  // nobody looked for the mentions yet
  expect(run.mock.calls).toEqual([[ListLinks.id, { uri }]]);
  fireEvent.click(screen.getByText("Named without a link"));
  await screen.findByText("There may be more.");
  fireEvent.click(screen.getByText("b"));
  // in the note's own tab, or a new one: the shell's
  expect(opened).toHaveBeenCalledWith("resource://w/b.md");
  rerender(panel("resource://w/pic.png"));
  screen.getByText("Open a Markdown note to see what links to it.");
});
