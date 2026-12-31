// The live cells of a Markdown text another fragment shows (the Markdown editor's preview, through
// @statewalker/system.files/cells): each cell's result in the element the preview keeps for it.

import type { PortableTextBlock } from "@portabletext/editor";
import { cellOf, type DrawCells } from "@statewalker/system.files/cells";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { frontMatter, isProperties, readDocument } from "../document.js";
import { summaryOf } from "./note.js";
import { CellBlock, CellsOfNote, type Tell } from "./page.js";

interface Shown {
  blocks: readonly PortableTextBlock[];
  front: string | undefined;
  places: readonly HTMLElement[];
}

/** The text's blocks, each cell named by its place among the cells: while one is typed, the others
 * stay the same cells and keep their state. */
function blocksOf(markdown: string) {
  const { blocks } = readDocument(markdown);
  let n = 0;
  return {
    front: frontMatter(blocks.find(isProperties)),
    blocks: blocks.map((block) => (isCellBlock(block) ? { ...block, _key: `cell-${n++}` } : block)),
  };
}
const isCellBlock = (
  block: PortableTextBlock,
): block is PortableTextBlock & { language: string; code?: unknown } =>
  block._type === "code" && "language" in block && !!cellOf(String(block.language ?? ""));

function Cells({ shown, ask }: { shown: Shown; ask: boolean }) {
  const tell = useRef<Tell>(undefined);
  const { blocks, front, places } = shown;
  useEffect(() => tell.current?.(blocks, front), [blocks, front]);
  const cells = blocks.filter(isCellBlock);
  // read otherwise than the preview read them: their code stays
  const same = cells.length === places.length;
  return (
    <CellsOfNote ask={ask} tell={tell}>
      {same
        ? cells.map((cell, i) => {
            const code = String(cell.code ?? "");
            return createPortal(
              <CellBlock
                id={cell._key}
                empty={false}
                echo={!!cellOf(String(cell.language))?.echo}
                hidden={!!cellOf(String(cell.language))?.hidden}
                summary={summaryOf(code)}
                code={<pre className="sw-pt-pre">{code || " "}</pre>}
              />,
              places[i] as HTMLElement,
              cell._key,
            );
          })
        : null}
    </CellsOfNote>
  );
}

export const drawCells: DrawCells = ({ ask, host }) => {
  const root = createRoot(host);
  /** Elements whose code gave way to their cell. */
  const taken = new WeakSet<HTMLElement>();
  return {
    show(markdown, places) {
      const shown = { ...blocksOf(markdown), places };
      if (shown.blocks.filter(isCellBlock).length === places.length)
        for (const place of places)
          if (!taken.has(place)) {
            taken.add(place);
            place.replaceChildren();
          }
      root.render(<Cells shown={shown} ask={ask} />);
    },
    dispose() {
      // not while React renders the page
      queueMicrotask(() => root.unmount());
    },
  };
};
