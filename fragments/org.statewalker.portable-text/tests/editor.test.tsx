// @vitest-environment jsdom
// The editor over a real document (client/client.tsx): opening a file changes nothing in it, and
// the Markdown its blocks can't hold is a field that writes to the document.

import { EditorView } from "@codemirror/view";
import type { ClientRenderer, EditorTool, InstanceContext } from "@statewalker/core.sdk/client";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { activate } from "../client/client.js";

const NOTE = "---\ntags: [plan]\n---\n\nTitle\n=====\n\n* a *star*\n\n- [ ] do it\n\n3. third\n";

let dispose: (() => void) | undefined;
beforeEach(() => {
  // jsdom has no layout: the editor asks where its selection is
  Range.prototype.getClientRects ??= () => [] as never;
  // nor what watches it, for a table's handles
  class Watches {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver ??= Watches as never;
  globalThis.IntersectionObserver ??= Watches as never;
});
afterEach(() => {
  dispose?.();
  cleanup();
});

async function opened(text: string) {
  type Define = Parameters<ClientRenderer["define"]>;
  let make: Define[1] | undefined;
  activate({ define: (...args: Define) => (make = args[1]) } as unknown as ClientRenderer);
  const written: string[] = [];
  const action = vi.fn();
  /** The project's files, as the files' commands tell them. */
  const paths = ["plan.md", "notes/a.md"];
  const run = vi.fn(async (id: string, input: { uri?: string }) => {
    if (id === "system.files/find-files") return { projects: [{ uri: "resource://p/", paths }] };
    const path = input.uri?.slice("resource://p/".length) ?? "";
    if (id === "system.files/write") paths.push(path);
    return { exists: paths.includes(path) };
  });
  let tools: readonly EditorTool[] = [];
  const context = {
    run,
    tools: (given: readonly EditorTool[]) => (tools = given),
    write: (_field: string, value: string) => written.push(value),
    set: (_field: string, value: string) => written.push(value),
    action,
  } as unknown as InstanceContext;
  const instance = await act(
    async () => make?.({ text, uri: "resource://p/notes/a.md", placeholder: "" }, context) as never,
  );
  const made = instance as unknown as {
    element: HTMLElement;
    update(props: object): void;
    dispose(): void;
  };
  document.body.append(made.element);
  dispose = () => {
    act(() => made.dispose());
    made.element.remove();
  };
  await screen.findByTestId("pt-editable");
  const update = (next: string) =>
    act(async () => made.update({ text: next, uri: "resource://p/notes/a.md", placeholder: "" }));
  /** The tool the page would show, and what it does when used there. */
  const tool = (id: string) => tools.find((t) => t.id === id);
  const use = (id: string) => act(async () => tool(id)?.run());
  return { written, action, run, update, tool, use, tools: () => tools.map((t) => t.id) };
}
const later = (ms: number) => act(() => new Promise((done) => setTimeout(done, ms)));

test("opening a file and leaving it writes nothing", async () => {
  const { written } = await opened(NOTE);
  await later(500);
  expect(written).toEqual([]);
});

test("a ticked task is written, the rest of the file as it was", async () => {
  const { written } = await opened(NOTE);
  await act(async () => fireEvent.click(screen.getByRole("checkbox")));
  await waitFor(() => expect(written.at(-1)).toBe(NOTE.replace("- [ ]", "- [x]")), {
    timeout: 3000,
  });
});

const typeIn = (field: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    field.focus();
    fireEvent.change(field, { target: { value } });
  });

const PROPERTIES =
  "---\ntitle: Plan # A\ntitle2: The roof\ndone: false\ntags: [plan]\n---\n\nText\n";

test("a property is written on its own line, the rest of the file as it was", async () => {
  const { written } = await opened(PROPERTIES);
  await typeIn(screen.getByRole<HTMLInputElement>("textbox", { name: "title2" }), "The wall ");
  await waitFor(() => expect(written.at(-1)).toBe(PROPERTIES.replace("roof", "wall")), {
    timeout: 3000,
  });
  await act(async () => fireEvent.click(screen.getByRole("checkbox", { name: "done" })));
  await typeIn(screen.getByRole<HTMLInputElement>("textbox", { name: "tags" }), "house");
  await act(async () =>
    fireEvent.keyDown(screen.getByRole("textbox", { name: "tags" }), { key: "Enter" }),
  );
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Remove plan" })));
  await waitFor(
    () =>
      expect(written.at(-1)).toBe(
        PROPERTIES.replace("roof", "wall").replace("false", "true").replace("plan]", "house]"),
      ),
    { timeout: 3000 },
  );
});

test("a property is added to a note without any, and removed with its front matter", async () => {
  const { written, use } = await opened("Text\n");
  expect(screen.queryByTestId("pt-properties")).toBeNull();
  await use("property");
  const name = screen.getByRole<HTMLInputElement>("textbox", { name: "New property" });
  expect(document.activeElement).toBe(name);
  await typeIn(name, "status");
  await act(async () => fireEvent.keyDown(name, { key: "Enter" }));
  const value = screen.getByRole<HTMLInputElement>("textbox", { name: "status" });
  expect(document.activeElement).toBe(value);
  await typeIn(value, "open");
  await waitFor(() => expect(written.at(-1)).toBe("---\nstatus: open\n---\n\nText\n"), {
    timeout: 3000,
  });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Remove status" })));
  await waitFor(() => expect(written.at(-1)).toBe("Text\n"), { timeout: 3000 });
});

test("a front matter that is no list of keys is a field with its text", async () => {
  const { written } = await opened("---\na: 1\na: 2\n---\n\nText\n");
  const field = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Properties" });
  await typeIn(field, field.value.replace("a: 2", "b: 2"));
  await waitFor(() => expect(written.at(-1)).toBe("---\na: 1\nb: 2\n---\n\nText\n"), {
    timeout: 3000,
  });
});

test("a code block's language and code are written as they are typed", async () => {
  const NOTE = "A\n\n```js\none()\n```\n\n* b\n";
  const { written } = await opened(NOTE);
  const type = (name: string, value: string) =>
    act(async () => {
      const field = screen.getByRole<HTMLTextAreaElement>("textbox", { name });
      field.focus();
      field.value = value;
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const code = EditorView.findFromDOM(screen.getByRole("textbox", { name: "Code" }));
  await act(async () => {
    code?.focus();
    code?.dispatch({ changes: { from: 5, insert: "\n  two()" } });
  });
  await waitFor(() => expect(written.at(-1)).toBe(NOTE.replace("one()", "one()\n  two()")), {
    timeout: 3000,
  });
  await type("Language", "ts");
  await waitFor(
    () => expect(written.at(-1)).toBe(NOTE.replace("js\none()", "ts\none()\n  two()")),
    { timeout: 3000 },
  );
});

test("the reading view: nothing to type in, a key comes back; a click follows a link in both", async () => {
  const { written, run, tool, tools, use } = await opened(
    "---\na: b\n---\n\nSee [the plan](../plan.md#roof).\n\n```\ncode\n```\n",
  );
  const link = () => screen.getByText("the plan").closest("a") as HTMLElement;
  const plan = ["system.files/open", { uri: "resource://p/plan.md" }];
  const follow = async () => {
    run.mockClear();
    await act(async () => fireEvent.click(link()));
    await waitFor(() => expect(run).toHaveBeenCalledWith(...plan));
  };
  await follow();
  expect(tools()).toContain("bold");
  await use("reading");
  expect(tools()).toEqual(["reading"]);
  expect(tool("reading")?.pressed).toBe(true);
  expect(screen.getByTestId("pt-editable").getAttribute("contenteditable")).toBe("false");
  expect(screen.queryByRole("textbox", { name: "Code" })).toBeNull();
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "a" }).disabled).toBe(true);
  await follow();
  await use("reading");
  expect(screen.getByTestId("pt-editable").getAttribute("contenteditable")).toBe("true");
  await later(400);
  expect(written).toEqual([]);
});

test("a link to a note that isn't there offers to make it, once", async () => {
  const { run, use } = await opened("See [the lamp](Lamp%20room.md).\n");
  await use("reading");
  await act(async () => fireEvent.click(screen.getByText("the lamp")));
  const create = await screen.findByRole("button", { name: "Create note" });
  expect(run).not.toHaveBeenCalledWith("system.files/open", expect.anything());
  await act(async () => fireEvent.click(create));
  const uri = "resource://p/notes/Lamp room.md";
  await waitFor(() => expect(run).toHaveBeenCalledWith("system.files/open", { uri }));
  expect(run).toHaveBeenCalledWith("system.files/write", { uri, text: "# Lamp room\n" });
  expect(screen.queryByTestId("pt-link-card")).toBeNull();
});

test("a task is ticked while reading", async () => {
  const { written, use } = await opened(NOTE);
  await use("reading");
  await act(async () => fireEvent.click(screen.getByRole("checkbox")));
  await waitFor(() => expect(written.at(-1)).toBe(NOTE.replace("- [ ]", "- [x]")), {
    timeout: 3000,
  });
  expect(screen.getByTestId("pt-editable").getAttribute("contenteditable")).toBe("false");
});

test("the reading view stays when another writer's text comes", async () => {
  const { update, tool, use } = await opened(NOTE);
  await use("reading");
  await update(NOTE.replace("a *star*", "their *star*"));
  await screen.findByText("their", { exact: false });
  expect(tool("reading")?.pressed).toBe(true);
});

test("a key typed in the text runs its tool; in a field only the note's own do", async () => {
  const { action, tool } = await opened(PROPERTIES);
  const field = screen.getByRole("textbox", { name: "title2" });
  const press = (at: HTMLElement, key: string) =>
    act(async () => fireEvent.keyDown(at, { key, code: `Key${key.toUpperCase()}`, ctrlKey: true }));
  expect(await press(field, "b")).toBe(true);
  expect(await press(field, "s")).toBe(false);
  expect(action).toHaveBeenCalledWith("save");
  expect(await press(screen.getByTestId("pt-editable"), "e")).toBe(false);
  expect(tool("reading")?.pressed).toBe(true);
});

test("a key typed in a code block's field formats nothing of the note", async () => {
  const { written } = await opened("# Para\n\n```js\none()\n```\n\nlast\n");
  const content = screen.getByRole("textbox", { name: "Code" });
  await act(async () => EditorView.findFromDOM(content)?.focus());
  await act(async () =>
    fireEvent.keyDown(content, { key: "2", code: "Digit2", ctrlKey: true, altKey: true }),
  );
  await act(async () => fireEvent.keyDown(content, { key: "b", code: "KeyB", ctrlKey: true }));
  await later(400);
  expect(written).toEqual([]);
  expect(document.activeElement).toBe(content);
});

test("Mod-S in such a field saves what is typed there", async () => {
  const { written, action } = await opened(NOTE);
  const field = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Markdown" });
  await act(async () => {
    field.focus();
    field.value = "5. fifth";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(
      new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true }),
    );
  });
  await waitFor(() => expect(action).toHaveBeenCalledWith("save"), { timeout: 3000 });
  expect(written.at(-1)).toBe(NOTE.replace("3. third", "5. fifth"));
});

test("another writer's text replaces the document, and is not written back respelled", async () => {
  const { written, update } = await opened(NOTE);
  await act(async () => fireEvent.click(screen.getByRole("checkbox")));
  await waitFor(() => expect(written).toHaveLength(1), { timeout: 3000 });
  const theirs = NOTE.replace("a *star*", "their *star*");
  await update(theirs);
  await screen.findByText("their", { exact: false }, { timeout: 3000 });
  await later(600);
  expect(written).toHaveLength(1);
  await act(async () => fireEvent.click(screen.getByRole("checkbox")));
  await waitFor(() => expect(written.at(-1)).toBe(theirs.replace("- [ ]", "- [x]")), {
    timeout: 3000,
  });
});

test("what is typed in such a field is written without leaving it, and when the editor closes", async () => {
  const { written } = await opened(NOTE);
  const field = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Markdown" });
  const type = (value: string) =>
    act(async () => {
      field.focus();
      field.value = value;
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  await type("5. fifth");
  await waitFor(() => expect(written.at(-1)).toBe(NOTE.replace("3. third", "5. fifth")), {
    timeout: 3000,
  });
  expect(document.activeElement).toBe(field);
  await type("6. sixth");
  dispose?.();
  dispose = undefined;
  expect(written.at(-1)).toBe(NOTE.replace("3. third", "6. sixth"));
});

test("another writer's text does not replace what is being typed", async () => {
  const { written, update } = await opened(NOTE);
  const field = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Markdown" });
  const typed = "5. fifth";
  await act(async () => {
    field.focus();
    field.value = typed;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await update(NOTE.replace("a *star*", "their *star*"));
  // both are kept, and what others wrote is shown once the typing rests (#915)
  const both = NOTE.replace("3. third", "5. fifth").replace("a *star*", "their *star*");
  await waitFor(() => expect(written.at(-1)).toBe(both), { timeout: 3000 });
  expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Markdown" }).value).toBe(typed);
  expect(document.activeElement).toBe(field);
  await screen.findByText("their", { exact: false }, { timeout: 3000 });
  expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Markdown" }).value).toBe(typed);
  await later(300);
  expect(written.at(-1)).toBe(both);
});

test("a table is edited in its cells, and one nobody touched stays as it is", async () => {
  const TABLES = "|A|B|\n|---|--:|\n|a|b|\n|  |c|\n\nText\n\n|X|\n|-|\n|y|\n\n- [ ] do\n";
  const { written } = await opened(TABLES);
  await act(async () => fireEvent.click(screen.getByRole("checkbox")));
  await waitFor(() => expect(written.at(-1)).toBe(TABLES.replace("[ ]", "[x]")), {
    timeout: 3000,
  });
  // in its cells, and nowhere else
  expect(screen.getAllByRole("table")).toHaveLength(2);
  expect(screen.getByText("a").closest("td, th")).not.toBeNull();
});
