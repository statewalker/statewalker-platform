// What a search found, marked in DOCX Editor by its own engine, over the pages as they are drawn.

import type { Editor } from "@docx-editor.dev/core/contracts/editor";
import { type FoundText, foundInParts } from "@statewalker/core.sdk/client";

/** The name of the marks of what a search found, among the engine's. */
const FOUND = "found";
/** Marks what was found from the heading `first` up to the one `end`, and brings the match the reader
 * was shown in sight. The engine draws the marks over its pages, never in the document. */
export function markFound(
  editor: Editor,
  found: FoundText,
  first: string | undefined,
  end: string | undefined,
): () => void {
  const all = editor.getParagraphs();
  const at = (id: string) => all.findIndex(({ blockId }) => blockId === id);
  const [from, to] = [first ? at(first) : 0, end ? at(end) : -1];
  const parts = all.slice(Math.max(0, from), to < 0 ? undefined : to);
  const { matches, nearest } = foundInParts(
    parts.map(({ text }) => text),
    found,
  );
  const ranges = matches.flatMap(({ part, from, to }) => {
    const paragraph = parts[part];
    return paragraph ? [{ blockId: paragraph.blockId, start: from, length: to - from }] : [];
  });
  const shown = ranges[nearest];
  if (!shown) return () => {};
  editor.setHighlights(FOUND, ranges, {
    color: "var(--sw-found)",
    activeColor: "var(--sw-found-nearest)",
    activeIndex: nearest,
  });
  if (shown.blockId !== first) editor.scrollToBlock(shown.blockId, { block: "center" });
  return () => void editor.setHighlights(FOUND, []);
}
