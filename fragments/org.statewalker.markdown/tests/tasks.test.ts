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

test("a tick changes one character, of its own line, whatever the line ends are", () => {
  for (const text of [NOTE, NOTE.replaceAll("\n", "\r\n")])
    for (const line of todoLines(text) as number[]) {
      const change = tick(text, line, true);
      if (!change) throw new Error(`no change on line ${line}`);
      const next = text.slice(0, change.from) + change.insert + text.slice(change.to);
      expect(next.length).toBe(text.length);
      const differ = next.split("\n").flatMap((l, i) => (l === text.split("\n")[i] ? [] : [i]));
      expect(differ).toEqual(/\[ \]/.test(text.split("\n")[line] ?? "") ? [line] : differ);
      expect(next.split("\n")[line]).toMatch(/\[x\]/);
    }
  expect(tick(NOTE, 0, true)).toBeUndefined();
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
});

test("a box of the preview ticks its line: sent as typing is, and drawn again with its focus", () => {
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
  const text = "- [ ] Call Dirk\n- [x] Send the quote\n";
  const editor = create({ uri: "resource://notes/a.md", text }, context);
  document.body.append(editor.element);
  const box = (name: string) =>
    document.querySelector(`[data-preview] input[aria-label="${name}"]`) as HTMLInputElement;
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
