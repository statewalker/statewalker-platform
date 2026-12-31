// @vitest-environment jsdom
// The code of a note's cells in the editor: out of view until the cell is worked in, kept in view by
// its pin, within reach of a hidden one; and what is offered while it is typed.

import { type CompletionContext, currentCompletions } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { aroundCell, namesFor, namesIn } from "../client/cells/around.js";
import { givenNames } from "../client/code-help.js";
import { readDocument } from "../client/document.js";
import { later, opened } from "./opened.js";

const cell = (said: string, code = "1 + 1") =>
  `Before\n\n\`\`\`${said}\n${code}\n\`\`\`\n\nAfter\n`;
const code = () => screen.queryByRole("textbox", { name: "Code" });
const pressOn = (text: string) =>
  act(async () => {
    fireEvent.pointerDown(screen.getByText(text));
    fireEvent.pointerUp(screen.getByText(text));
  });
const press = (name: string | RegExp) =>
  act(async () => fireEvent.click(screen.getByRole("button", { name })));

test("the code of a cell opens to be edited, and closes as one goes elsewhere", async () => {
  const note = await opened(cell("js cell"), { cells: "ask" });
  expect(code()).toBeNull();
  await press("Show code");
  await waitFor(() => expect(document.activeElement).toBe(code()));
  await pressOn("After");
  // not under the pointer, which another press may follow
  expect(code()).not.toBeNull();
  await waitFor(() => expect(code()).toBeNull());
  await note.becomes(cell("js cell"));
});

test("the cursor that comes to a cell opens its code, and closes it as it leaves", async () => {
  const note = await opened(cell("js cell"), { cells: "ask" });
  const [before, own] = note.value();
  const on = (block: typeof own) => {
    const child = (block?.children as { _key: string }[] | undefined)?.[0];
    const path = [{ _key: block?._key }, ...(child ? ["children", { _key: child._key }] : [])];
    const point = { path, offset: 0 };
    return note.send({ type: "select", at: { anchor: point, focus: point } } as never);
  };
  await on(own);
  await waitFor(() => expect(code()).not.toBeNull());
  await on(before);
  await waitFor(() => expect(code()).toBeNull());
});

test("a line of the note's Markdown is gone to, inside a cell too", async () => {
  const note = await opened(cell("js cell", "const a = 1;\na + 1"), { cells: "ask" });
  await waitFor(() => expect(note.go()).toBeTruthy());
  await act(async () => note.go()?.({ startLine: 5 }));
  await waitFor(() => expect(document.activeElement).toBe(code()));
  await waitFor(() => expect(getSelection()?.anchorNode?.textContent).toBe("a + 1"));
});

test("a pinned cell keeps its code in view; the pin is written in the note", async () => {
  const note = await opened(cell("js cell"), { cells: "ask" });
  await press("Keep the code in view");
  expect(code()).not.toBeNull();
  await note.becomes(cell("js cell echo"));
  await pressOn("After");
  await later(500);
  expect(code()).not.toBeNull();
  await press("Show the code only while it is edited");
  await note.becomes(cell("js cell"));
});

test("a hidden cell is a line that opens its code", async () => {
  await opened(cell("js cell hidden", "const rate = 2;"), { cells: "ask" });
  expect(code()).toBeNull();
  await press(/const rate = 2;/);
  await waitFor(() => expect(document.activeElement).toBe(code()));
  within(code() as HTMLElement).getByText(/rate/);
});

test("a plain code block shows its code, and no result", async () => {
  await opened(cell("js"), { cells: "ask" });
  expect(code()).not.toBeNull();
  expect(screen.queryByRole("button", { name: /Run the cells/ })).toBeNull();
});

const NOTE = `---
grant: 12000
---

# Costs

| Item | Cost |
| --- | --- |
| Lamp | 12 |

\`\`\`js cell
const total = d3.sum(tables.Costs, (row) => row.Cost);
function tax(sum) { return sum * 0.2; }
\`\`\`

\`\`\`js cell
to
\`\`\`
`;

test("a cell is offered what the note's other cells define, its tables and its properties", () => {
  const [front, ...blocks] = readDocument(NOTE).blocks;
  const own = String(blocks.at(-1)?._key);
  const said = (front as { markdown?: string } | undefined)?.markdown;
  const offered = (text: string) => {
    const state = EditorState.create({ doc: text });
    const context = {
      state,
      pos: text.length,
      explicit: true,
      matchBefore: (at: RegExp) => {
        const found = at.exec(text);
        return found && { from: found.index, to: text.length, text: found[0] };
      },
    } as unknown as CompletionContext;
    return givenNames(() => namesFor(blocks, said, own))(context)?.options.map((o) => o.label);
  };
  expect(offered("to")).toEqual(expect.arrayContaining(["total", "tax", "tables", "Plot"]));
  expect(offered("tables.")).toEqual(["Costs"]);
  expect(offered("properties.")).toEqual(["grant"]);
  // what the language's own help reads before the cell's code
  const { before } = aroundCell(blocks, said, own);
  expect(before).toContain("const total = d3.sum");
  expect(before).toContain('"Lamp"');
  expect(before).not.toMatch(/^to$/m);
});

test("completions come as a cell's code is typed", async () => {
  await opened(NOTE.replaceAll("js cell", "js cell echo"), { cells: "ask" });
  const fields = await screen.findAllByRole("textbox", { name: "Code" });
  const view = EditorView.findFromDOM(fields[1] as HTMLElement) as EditorView;
  view.focus();
  await later(50);
  const at = view.state.doc.length;
  view.dispatch({
    changes: { from: at, insert: "t" },
    selection: { anchor: at + 1 },
    userEvent: "input.type",
  });
  await waitFor(() => {
    expect(currentCompletions(view.state).map((o) => o.label)).toContain("total");
  });
});

test("the names a cell gives are those it declares at the start of a line", () => {
  expect(namesIn("const {a, b: c} = x;\nviewof size = 1\nlet n = 2;\n  const inner = 3;")).toEqual(
    expect.arrayContaining(["a", "c", "size", "n"]),
  );
  expect(namesIn("  const inner = 3;")).toEqual([]);
});

test("a note that is a page of a site has that page beside it, until it is put away", async () => {
  const embedded: string[] = [];
  const note = await opened("```js\n1 + 1\n```\n", {
    page: "yes",
    source: "text/editor",
    embed: (_at: HTMLElement, slot: string) => {
      embedded.push(slot);
      return () => embedded.pop();
    },
  });
  expect(embedded).toEqual(["note.page"]);
  expect(note.page.dataset.page).toBe("yes");
  expect(note.tool("page")?.pressed).toBe(true);
  await note.use("page");
  expect(note.page.dataset.page).toBe("");
  await waitFor(() => expect(note.tool("page")?.pressed).toBe(false));
});

test("this editor is made the one Markdown files open in", async () => {
  const note = await opened("Text\n", { source: "text/editor" });
  expect(note.tool("default-editor")?.pressed).toBe(false);
  await note.use("default-editor");
  expect(note.run).toHaveBeenLastCalledWith("system.workbench/set-setting", {
    key: "system.files/markdown-editor",
    value: "org.statewalker.portable-text/editor",
  });
});

test("a diagram is drawn in place of its text where the page can; a press opens the text", async () => {
  const { provideDiagrams } = await import("@statewalker/system.files/diagrams");
  provideDiagrams(async (places) => {
    for (const place of places) place.replaceChildren(`drawn: ${place.textContent}`);
  });
  await opened("```mermaid\ngraph TD\n```\n");
  const drawn = await screen.findByText("drawn: graph TD");
  expect(code()).toBeNull();
  await act(async () => fireEvent.click(drawn));
  await waitFor(() => expect(code()).not.toBeNull());
});

test("the keys go from a cell on: Enter into its code, the arrows to a new line after the last", async () => {
  const text = "```js cell\n1 + 1\n```\n";
  const note = await opened(text, { cells: "ask" });
  const point = { path: [{ _key: note.value()[0]?._key }], offset: 0 };
  await note.send({ type: "select", at: { anchor: point, focus: point } } as never);
  await note.send({ type: "insert.break" });
  await waitFor(() => expect(document.activeElement).toBe(code()));
  await act(async () => {
    fireEvent.keyDown(code() as HTMLElement, { key: "ArrowDown" });
  });
  await waitFor(() => expect(note.value()).toHaveLength(2));
  await note.type("End");
  await note.becomes(`${text}\nEnd\n`);
});
