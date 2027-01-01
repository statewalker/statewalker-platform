// @vitest-environment jsdom
// The pages DOCX Editor gives the page's Outline, drawn by its own engine.

import type { Editor } from "@docx-editor.dev/core/contracts/editor";
import { DocxEditor } from "@docx-editor.dev/react";
import type { DocumentPages } from "@statewalker/core.sdk/client";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { useDocxPages } from "../client/docx-pages.js";
import { fitted } from "../client/frame.js";
import { makeWord } from "../src/word/edit.js";

// jsdom lays nothing out
beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(cleanup);

test("a page or a slide of any shape fits in a thumbnail's room", () => {
  expect(fitted({ width: 960, height: 540 })).toEqual({ width: 112, height: 63 });
  expect(fitted({ width: 100, height: 300 })).toEqual({ width: 50, height: 150 });
});

test("a page of DOCX Editor is drawn in the element given, and again after an edit", async () => {
  const markdown = Array.from({ length: 120 }, (_, i) => `Paragraph ${i + 1}.`).join("\n\n");
  const { bytes } = await makeWord("a.docx", markdown, async () => undefined);
  let editor: Editor | undefined;
  let pages: Pick<DocumentPages, "sizes" | "draw"> | undefined;
  function Pages(p: { editor: Editor | null; count: number; edits: number }) {
    pages = useDocxPages(p.editor, p.count, p.edits);
    return null;
  }
  const draw = (given: Editor | null, count: number, edits: number) => (
    <DocxEditor.Root
      document={bytes}
      onReady={(ready) => {
        editor = ready as unknown as Editor;
      }}
    >
      <DocxEditor.Viewport>
        <DocxEditor.Content />
      </DocxEditor.Viewport>
      <Pages editor={given} count={count} edits={edits} />
    </DocxEditor.Root>
  );
  const view = render(draw(null, 0, 0));
  await waitFor(() => expect(editor?.snapshot().page.total).toBeGreaterThan(1), { timeout: 5000 });
  expect(pages?.sizes).toEqual([]);
  const count = editor?.snapshot().page.total ?? 0;
  await act(async () => view.rerender(draw(editor ?? null, count, 0)));
  expect(pages?.sizes).toHaveLength(count);
  const into = document.createElement("span");
  pages?.draw(2, into);
  expect(into.querySelectorAll(".docx-page")).toHaveLength(1);
  expect(into.textContent).toContain("Paragraph");
  expect(into.textContent).not.toContain("Paragraph 1.");
  // the page stands at the top of the element, not where it is in the document
  expect(Number.parseFloat((into.firstElementChild as HTMLElement).style.top)).toBeLessThan(-100);
  const before = pages?.draw;
  await act(async () => view.rerender(draw(editor ?? null, count, 1)));
  expect(pages?.draw).toBe(before);
  await waitFor(() => expect(pages?.draw).not.toBe(before), { timeout: 2000 });
});
