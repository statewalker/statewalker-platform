// @vitest-environment jsdom
// The todos of a note: the source line of each as the preview draws them, the one character a tick
// changes, and a box of the editor's preview ticking its line as typing there would.

import { afterEach, expect, test, vi } from "vitest";
import { MARKDOWN_EDITOR } from "../src/api.js";
import { activate } from "../src/client.js";
import { createRenderer } from "../src/render.js";
import { tick, todoLines } from "../src/tasks.js";

const NOTE = `# Meeting

- [ ] Call Dirk
- [x] Send the quote
  - [ ] with the plans
    and the photos

  1. [ ] numbered
- no todo

\`\`\`md
- [ ] an example
\`\`\`

> - [ ] quoted

* [X] last
`;

const drawn = (text: string) =>
  (createRenderer("resource://notes/a.md")(text).match(/type="checkbox"/g) ?? []).length;

test("each todo drawn has its line; a checklist in a code block is none", () => {
  const lines = NOTE.split("\n");
  const found = todoLines(NOTE).map((l) => lines[l ?? -1]);
  expect(found).toEqual([
    "- [ ] Call Dirk",
    "- [x] Send the quote",
    "  - [ ] with the plans",
    "  1. [ ] numbered",
    "> - [ ] quoted",
    "* [X] last",
  ]);
  expect(drawn(NOTE)).toBe(found.length);
});

test("a tick is one character of its own line, whatever the line ends are", () => {
  const lines = NOTE.split("\n");
  for (const end of ["\n", "\r\n", "\r"]) {
    const text = NOTE.replaceAll("\n", end);
    expect(todoLines(text)).toEqual(todoLines(NOTE));
    for (const line of todoLines(text) as number[]) {
      const change = tick(text, line, true);
      if (!change) throw new Error(`no change on line ${line}`);
      expect(change.line).toBe(line);
      expect(change.of).toBe(lines[line]);
      expect(lines[line]?.slice(change.column - 1, change.column + 2)).toMatch(/^\[[ xX]\]$/);
    }
  }
  expect(tick(NOTE, 0, true)).toBeUndefined();
});

test("a todo after a quote, whose lines the parser joins, is found; one that two lines could be is not", () => {
  expect(todoLines("> # Tip\n2. [ ] A\n3. [ ] B\n4. [ ] C\n")).toEqual([1, 2, 3]);
  expect(todoLines("> # Tip\n2. [ ] same\n3. [ ] same\n")).toEqual([1, 2]);
  expect(todoLines("- - [ ] nested\n")).toEqual([0]);
  // the same words in a code block: which line is the todo's is not certain
  expect(todoLines("```\n- [ ] same\n```\n\n- [ ] same\n- [ ] other\n")).toEqual([undefined, 5]);
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
});

/** The editor of a note, on the page: what it writes, and the box of a todo by its words. */
function opened(text: string) {
  vi.useFakeTimers();
  // biome-ignore lint/suspicious/noExplicitAny: the renderer's factory, as the page calls it
  let create: any;
  activate({
    define: (name: string, f: unknown) => {
      if (name === MARKDOWN_EDITOR) create = f;
    },
  } as never);
  const write = vi.fn();
  const context = { write, action: vi.fn(), run: vi.fn(), content: { read: vi.fn() } };
  const editor = create({ uri: "resource://notes/a.md", text }, context);
  document.body.append(editor.element);
  const box = (name: string) =>
    document.querySelector(`[data-preview] input[aria-label="${name}"]`) as HTMLInputElement;
  return { editor, write, box };
}

test("a box of the preview ticks its line: sent as typing is, and drawn again with its focus", () => {
  const { editor, write, box } = opened("- [ ] Call Dirk\n- [x] Send the quote\n");
  expect(box("Call Dirk").disabled).toBe(false);
  box("Call Dirk").focus();
  box("Call Dirk").click();
  vi.advanceTimersByTime(500);
  expect(write).toHaveBeenLastCalledWith("text", "- [x] Call Dirk\n- [x] Send the quote\n");
  expect(box("Call Dirk").checked).toBe(true);
  expect(document.activeElement).toBe(box("Call Dirk"));
  // two in a row, faster than the preview follows typing
  box("Call Dirk").click();
  box("Send the quote").click();
  vi.advanceTimersByTime(500);
  expect(write).toHaveBeenLastCalledWith("text", "- [ ] Call Dirk\n- [ ] Send the quote\n");
  editor.dispose();
});

test("in a note with Windows line ends, a box ticks its own todo", () => {
  const note = "# Shopping\r\n\r\nFor the weekend.\r\n\r\n- [ ] Milk\r\n- [ ] Bread\r\n- [ ] D\r\n";
  for (const name of ["Milk", "Bread", "D"]) {
    const { editor, write, box } = opened(note);
    box(name).click();
    vi.advanceTimersByTime(500);
    const wrote = String(write.mock.lastCall?.[1]).replaceAll("\r\n", "\n");
    expect(wrote).toBe(note.replaceAll("\r\n", "\n").replace(`[ ] ${name}`, `[x] ${name}`));
    editor.dispose();
    document.body.innerHTML = "";
  }
});

test("a note changed elsewhere, whatever ends its lines: a box still ticks its own todo", () => {
  for (const end of ["\n", "\r\n", "\r"]) {
    const note = (milk: string) => ["# Shopping", "", `- [ ] ${milk}`, "- [ ] Bread"].join(end);
    const { editor, write, box } = opened(note("Milk"));
    editor.update({ uri: "resource://notes/a.md", text: note("Oat milk") });
    vi.advanceTimersByTime(500);
    expect(box("Oat milk")).not.toBeNull();
    box("Bread").click();
    vi.advanceTimersByTime(500);
    // saved with the line ends it had (a lone return is nobody's any more)
    const eol = end === "\r\n" ? end : "\n";
    expect(write).toHaveBeenLastCalledWith(
      "text",
      ["# Shopping", "", "- [ ] Oat milk", "- [x] Bread"].join(eol),
    );
    editor.dispose();
    document.body.innerHTML = "";
  }
});

test("a document's properties are shown as they are, not as a heading", () => {
  const render = createRenderer("resource://notes/a.md");
  const html = render("---\nsources: [<b>, src/**]\n---\n# Works\n");
  expect(html).toContain("<pre data-front-matter><code>sources: [&lt;b&gt;, src/**]</code></pre>");
  expect(html).toContain("<h1>Works</h1>");
  expect(html).not.toContain("<h2>");
  // a text between two lines is no list of keys
  expect(render("---\nPlain words.\n\n---\n")).toContain("Plain words.");
  expect(render("---\nPlain words.\n\n---\n")).not.toContain("<pre");
  const parts = render("---\n# Part one: the plan\n\nPlain words.\n\n- [ ] do\n\n---\nrest\n");
  expect(parts).toContain("<h1>Part one: the plan</h1>");
  expect(parts).toContain("checkbox");
  // a small file that would keep a careless search busy for hours
  const from = performance.now();
  render(`---\n${"# ".repeat(5000)}\n---\n`);
  expect(performance.now() - from).toBeLessThan(1000);
});
