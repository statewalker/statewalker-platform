// @vitest-environment jsdom
// The editor's outline: going to a heading moves the source's cursor there and shows the same
// heading in the preview, also below a front matter.

import {
  type DocumentOutline,
  FOUND_HIGHLIGHT,
  FOUND_NEAREST_HIGHLIGHT,
  type GoToPlace,
} from "@statewalker/core.sdk/client";
import { afterEach, expect, test, vi } from "vitest";
import { MARKDOWN_EDITOR } from "../src/api.js";
import { activate } from "../src/client.js";

// jsdom measures no text
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

afterEach(() => {
  document.body.innerHTML = "";
});

const TEXT = "# Plan\n\ntext\n\n## Goals\n\ntext\n\n## Tools\n";

test.each([
  ["a note", TEXT],
  ["a note with a front matter", `---\ntitle: Plan\n---\n\n${TEXT}`],
])("%s: a heading in the source and in the preview", async (_, text) => {
  // biome-ignore lint/suspicious/noExplicitAny: the renderer's factory, as the page calls it
  let create: any;
  activate({
    define: (name: string, f: unknown) => {
      if (name === MARKDOWN_EDITOR) create = f;
    },
  } as never);
  const outline = vi.fn<(o: DocumentOutline) => void>();
  const context = { write: vi.fn(), action: vi.fn(), run: vi.fn(), content: {}, outline };
  const editor = create({ uri: "resource://notes/a.md", text }, context);
  document.body.append(editor.element);
  const shown: string[] = [];
  Element.prototype.scrollIntoView = function () {
    shown.push(this.textContent ?? "");
  };
  await vi.waitFor(() => expect(outline.mock.lastCall?.[0].entries).toHaveLength(1));
  const [plan] = outline.mock.lastCall?.[0].entries ?? [];
  expect(plan?.label).toBe("Plan");
  for (const entry of [plan, ...(plan?.children ?? [])]) {
    outline.mock.lastCall?.[0].go(entry?.id ?? "");
    expect(shown.at(-1)).toBe(entry?.label);
    expect(editor.element.querySelector(".cm-activeLine")?.textContent).toMatch(
      new RegExp(`^#+ ${entry?.label}$`),
    );
  }
  editor.dispose();
});

test("goes to a section in the source and in the preview, once its text came", async () => {
  // biome-ignore lint/suspicious/noExplicitAny: the renderer's factory, as the page calls it
  let create: any;
  activate({
    define: (name: string, f: unknown) => {
      if (name === MARKDOWN_EDITOR) create = f;
    },
  } as never);
  const places = vi.fn<(go: GoToPlace) => void>();
  const context = { write: vi.fn(), action: vi.fn(), run: vi.fn(), content: {}, places };
  const text = "# Plan\n\n> ## Goals\n\n## Goals\n\n## See [the guide](guide.md)\n";
  const uri = "resource://notes/a.md";
  const editor = create({ uri, text: "" }, context);
  document.body.append(editor.element);
  const shown: Element[] = [];
  Element.prototype.scrollIntoView = function () {
    shown.push(this);
  };
  const line = () => editor.element.querySelector(".cm-activeLine")?.textContent;
  places.mock.lastCall?.[0]({ startLine: 7, section: "see-the-guideguidemd" });
  editor.update({ uri, text });
  await vi.waitFor(() => expect(shown.map((h) => h.textContent)).toEqual(["See the guide"]));
  expect(line()).toBe("## See [the guide](guide.md)");
  // the note's own heading, not the one it quotes
  places.mock.lastCall?.[0]({ startLine: 5, section: "goals" });
  expect(shown.at(-1)?.closest("blockquote")).toBeNull();
  expect(shown.at(-1)?.textContent).toBe("Goals");
  expect(line()).toBe("## Goals");
  // what a search found there is marked in the source and in the preview, which stays as it is
  const marks = new Map<string, Set<Range>>();
  vi.stubGlobal("CSS", { ...globalThis.CSS, highlights: marks });
  vi.stubGlobal("Highlight", Set);
  const preview = editor.element.querySelector(".sw-markdown")?.innerHTML;
  const found = { pattern: "guide|goals", flags: "iu" };
  places.mock.lastCall?.[0]({ startLine: 7, endLine: 7, section: "see-the-guideguidemd", found });
  await vi.waitFor(() =>
    expect([...(marks.get(FOUND_NEAREST_HIGHLIGHT) ?? [])].map(String)).toEqual(["guide"]),
  );
  expect(marks.get(FOUND_HIGHLIGHT)?.size ?? 0).toBe(0);
  expect(editor.element.querySelector(".cm-found-nearest")?.textContent).toBe("guide");
  expect(editor.element.querySelector(".sw-markdown")?.innerHTML).toBe(preview);
  // typing in the source is moving on from the preview too, which stays unmarked as it is drawn anew
  const source = editor.element.querySelector(".cm-content");
  const left = () => marks.get(FOUND_NEAREST_HIGHLIGHT)?.size ?? 0;
  const title = () => editor.element.querySelector(".sw-markdown h1")?.textContent;
  source?.dispatchEvent(new Event("beforeinput", { bubbles: true }));
  expect(left()).toBe(0);
  editor.update({ uri, text: `# New\n\n${text}` });
  await vi.waitFor(() => expect(title()).toBe("New"));
  await new Promise((done) => setTimeout(done, 60));
  expect(left()).toBe(0);
  // a heading that comes above the section: the marks stay in it
  const again = { pattern: "goals", flags: "iu" };
  places.mock.lastCall?.[0]({ startLine: 7, section: "goals", found: again });
  await vi.waitFor(() => expect(left()).toBe(1));
  editor.update({ uri, text: `# Newer\n\n## Newest\n\n${text}` });
  await vi.waitFor(() => expect(title()).toBe("Newer"));
  await new Promise((done) => setTimeout(done, 60));
  const [now] = marks.get(FOUND_NEAREST_HIGHLIGHT) ?? [];
  expect(now?.startContainer.parentElement?.textContent).toBe("Goals");
  expect(now?.startContainer.parentElement?.closest("blockquote")).toBeNull();
  // a press in the preview takes the source's marks too
  expect(editor.element.querySelector(".cm-found")).not.toBeNull();
  const heading = editor.element.querySelector(".sw-markdown h1");
  heading?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  expect(left()).toBe(0);
  expect(editor.element.querySelector(".cm-found")).toBeNull();
  editor.dispose();
  expect(marks.get(FOUND_NEAREST_HIGHLIGHT)?.size ?? 0).toBe(0);
  vi.unstubAllGlobals();
});
