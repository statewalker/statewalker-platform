// @vitest-environment jsdom
// The editor over a real document (client/client.tsx): opening a file changes nothing in it, and
// the Markdown its blocks can't hold is a field that writes to the document.

import { EditorView } from "@codemirror/view";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { close, later, opened } from "./opened.js";

const NOTE = "---\ntags: [plan]\n---\n\nTitle\n=====\n\n* a *star*\n\n- [ ] do it\n\n3. third\n";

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

test("who may only read the file ticks no task", async () => {
  await opened(NOTE, { reading: true });
  expect((screen.getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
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

test("the page's keys work on a view in the text; Tab leaves a block that is no text", async () => {
  const pressed = vi.fn();
  const note = await opened("before\n\n![costs](costs.chart)\n\nafter\n", {
    embed: (at: HTMLElement) => {
      at.innerHTML = "<button>Refresh</button><input aria-label='Cell'>";
      return () => at.replaceChildren();
    },
  });
  const press = (at: HTMLElement, init: object) => act(async () => fireEvent.keyDown(at, init));
  const onKey = (e: KeyboardEvent) => {
    pressed(e.key, (e.target as Element).tagName);
    if (e.key === "p") e.preventDefault();
  };
  addEventListener("keydown", onKey);
  try {
    const refresh = await screen.findByRole("button", { name: "Refresh" });
    // the page took it, so the browser does not print
    expect(await press(refresh, { key: "p", ctrlKey: true })).toBe(false);
    expect(await press(refresh, { key: "x" })).toBe(true);
    await press(screen.getByRole("textbox", { name: "Cell" }), { key: "e", altKey: true });
    expect(pressed.mock.calls).toEqual([
      ["p", "DIV"],
      ["e", "INPUT"],
    ]);
  } finally {
    removeEventListener("keydown", onKey);
  }
  const text = screen.getByTestId("pt-editable");
  const [, chart] = note.value();
  const on = { path: [{ _key: chart?._key }], offset: 0 };
  await note.send({ type: "select", at: { anchor: on, focus: on } } as never);
  // not prevented: the browser goes on with it
  expect(await press(text, { key: "Tab", code: "Tab" })).toBe(true);
  expect(await press(text, { key: "Tab", code: "Tab", shiftKey: true })).toBe(true);
});

test("Ctrl+Enter opens the link the cursor is in; the menu Insert and / after a word offer one", async () => {
  const open = vi.fn(async () => undefined);
  const note = await opened("See [the plan](../plan.md) now\n", { open });
  const text = screen.getByTestId("pt-editable");
  const [block] = note.value() as { _key: string; children: { _key: string }[] }[];
  const at = (child: number, offset: number) => {
    const path = [{ _key: block?._key }, "children", { _key: block?.children[child]?._key }];
    const point = { path, offset };
    return note.send({ type: "select", at: { anchor: point, focus: point } } as never);
  };
  await at(1, 3);
  const keys = { key: "Enter", code: "Enter", ctrlKey: true };
  expect(await act(async () => fireEvent.keyDown(text, keys))).toBe(false);
  await waitFor(() => expect(open).toHaveBeenCalledWith("resource://p/plan.md", expect.anything()));
  await at(2, 4);
  expect(note.tools()).not.toContain("open-link");
  expect(note.tools()).toContain("link-to");
  await note.type(" /");
  const names = () => screen.getAllByRole("option").map((o) => o.textContent);
  await waitFor(() => expect(names()).toEqual(["Link to a note[[", "Picture or note!["]));
  await note.type("lin");
  await waitFor(() => expect(names()).toEqual(["Link to a note[["]));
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
  close();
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

test("letters typed on a last block that is no text start a new line under it", async () => {
  const { editor, send, value, becomes } = await opened("One\n\n---\n");
  const path = [{ _key: String(value().at(-1)?._key) }];
  await send({ type: "focus" });
  await send({
    type: "select",
    at: { anchor: { path, offset: 0 }, focus: { path, offset: 0 } },
  } as never);
  await waitFor(() => expect(editor().getSnapshot().context.selection?.focus.path).toEqual(path));
  act(() => screen.getByTestId("pt-editable").focus());
  const none = { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };
  await send({
    type: "keyboard.keydown",
    originEvent: { key: "N", code: "KeyN", ...none },
  } as never);
  await send({ type: "insert.text", text: "ow" } as never);
  await becomes("One\n\n---\n\nNow\n");
});

test("a page that holds only its heading takes what is typed under it, and is not written before", async () => {
  const { send, value, written, type, becomes } = await opened("# 2027-01-01\n\n");
  await send({ type: "focus" });
  await waitFor(() => expect(value()).toHaveLength(2));
  await new Promise((r) => setTimeout(r, 1500));
  expect(written.filter((text) => text !== "# 2027-01-01\n\n")).toEqual([]);
  await type("The attic");
  await becomes("# 2027-01-01\n\nThe attic\n");
});

test("a click on the page under a last heading starts a line there, one on the heading does not", async () => {
  const { send, value, type, becomes } = await opened("One\n\n# Two\n");
  const last = value().at(-1) as unknown as { _key: string; children: { _key: string }[] };
  const point = {
    path: [{ _key: last._key }, "children", { _key: last.children[0]?._key }],
    offset: 3,
  };
  const click = (isEditor: boolean) =>
    send({
      type: "mouse.click",
      position: {
        block: "end",
        isEditor,
        isContainer: false,
        selection: { anchor: point, focus: point },
      },
    } as never);
  await click(false);
  expect(value()).toHaveLength(2);
  await click(true);
  expect(value()).toHaveLength(3);
  await type("under");
  await becomes("One\n\n# Two\n\nunder\n");
});

test("Picture… left with Escape leaves the page as it was; one typed stays", async () => {
  const { send, use, type, value } = await opened("One\n");
  const text = () => (value()[0] as unknown as { children: { text: string }[] }).children[0]?.text;
  await send({ type: "focus" });
  await use("picture");
  await waitFor(() => expect(text()).toContain("!["));
  fireEvent.keyDown(window, { key: "l" });
  await type("la");
  fireEvent.keyDown(window, { key: "Escape" });
  await waitFor(() => expect(text()).toBe("One"));
  await type("![");
  fireEvent.keyDown(window, { key: "Escape" });
  expect(text()).toContain("![");
});

test("the head of a kept web page reads as a person's: names, a day, and no mark (#1170)", async () => {
  document.documentElement.lang = "de";
  const texts = JSON.stringify({ "property.address": "Adresse", "property.read": "Gelesen am" });
  const at = "2027-01-02T12:14:53.979Z";
  const note = `---\ntitle: Stoves\naddress: https://x.org/\nread: ${at}\nmark: a6771242\n---\n\nText.\n`;
  await opened(note, { texts });
  const head = screen.getByTestId("pt-properties");
  expect([...head.querySelectorAll("[data-property] > span")].map((e) => e.textContent)).toEqual([
    "Title",
    "Adresse",
    "Gelesen am",
  ]);
  const read = screen.getByLabelText<HTMLInputElement>("Gelesen am");
  expect(read.value).toContain("2. Januar 2027");
  fireEvent.focus(read);
  expect(read.value).toBe(at);
  fireEvent.blur(read);
  document.documentElement.lang = "";
});
