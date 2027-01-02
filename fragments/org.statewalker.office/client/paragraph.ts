// Where the paragraph with the cursor is in a Word document, whatever engine draws it: the page puts
// the handle of its tools beside it (core.sdk/client's `SelectionPlace`).

import type { SelectionPlace } from "@statewalker/core.sdk/client";
import { useEffect, useMemo, useState } from "react";

/** How an engine draws a document, as selectors. */
export interface Drawn {
  page: string;
  paragraph: string;
  /** All that stands where the text of a page does. */
  text: string;
  /** The attribute that names a paragraph, also when it is drawn anew. */
  id: string;
}

/** Where the text of the page `paragraph` is on starts, the numbers of its lists and its tables
 * included: what is before it is the margin. */
function textStart(paragraph: Element, { page, text }: Drawn): number {
  const on = paragraph.closest(page) ?? paragraph;
  const lefts = [paragraph, ...on.querySelectorAll(text)]
    .map((e) => e.getBoundingClientRect())
    .filter((r) => r.width)
    .map((r) => r.left);
  return Math.min(...lefts);
}

/** Where the paragraph with the cursor is, for its tools; `changes` is another one as the document
 * changes, `layout` as its pages are laid out anew (another zoom, comments beside them). */
export function useParagraphPlace(
  scroller: HTMLElement | null,
  drawn: Drawn,
  changes: unknown,
  layout: string,
) {
  const [at, setAt] = useState<{ paragraph: Element; field: HTMLElement | null }>();
  useEffect(() => {
    if (!scroller) return setAt(undefined);
    const moved = () => {
      const { anchorNode: node } = document.getSelection() ?? {};
      if (!node || !scroller.contains(node)) return;
      const element = node instanceof Element ? node : node.parentElement;
      const paragraph = element?.closest(drawn.paragraph);
      const active = document.activeElement as HTMLElement | null;
      // a tool used by keyboard has the focus while the text changes
      const tool = active?.closest("[data-selection-tools]");
      if (paragraph)
        setAt((was) => {
          const field = tool ? (was?.field ?? null) : active;
          return was?.paragraph === paragraph && was.field === field ? was : { paragraph, field };
        });
    };
    document.addEventListener("selectionchange", moved);
    return () => document.removeEventListener("selectionchange", moved);
  }, [scroller, drawn]);
  // told again as the document or the pages' layout changes: the paragraph may be taller, drawn anew
  // or elsewhere
  return useMemo<SelectionPlace | undefined>(() => {
    if (!scroller || !at) return undefined;
    const node = at.paragraph.getAttribute(drawn.id);
    return {
      kind: "text",
      within: scroller,
      rect() {
        // the engine draws a paragraph anew as it changes
        const shown = at.paragraph.isConnected
          ? at.paragraph
          : node === null
            ? null
            : scroller
                .querySelector(`[${drawn.id}="${CSS.escape(node)}"]`)
                ?.closest(drawn.paragraph);
        if (!shown) return undefined;
        const { top, right, bottom } = shown.getBoundingClientRect();
        const left = textStart(shown, drawn);
        return new DOMRect(left, top, right - left, bottom - top);
      },
      focus: () => at.field?.focus(),
    };
  }, [scroller, at, drawn, changes, layout]);
}
