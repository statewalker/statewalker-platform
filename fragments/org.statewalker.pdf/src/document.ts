// A PDF's pages as a document: a section for each page that has text, with its headings, paragraphs
// and lists. The pages themselves are read in a Worker of their own (read.ts).

import type { ContentBlock, ContentDocument } from "@statewalker/system.files/api";
import {
  blocksToMarkdown,
  documentOf,
  type SectionSource,
} from "@statewalker/system.files/content";
import { type PdfPages, type PdfParagraph, TITLE } from "./pages.js";

/** The levels of the sizes larger than most of the text's; the largest is the first. */
function headingLevels(pages: readonly PdfParagraph[][]): (p: PdfParagraph) => number | undefined {
  const sizes = new Map<number, number>();
  const half = (size: number) => Math.round(size * 2) / 2;
  for (const { text, size, recognized } of pages.flat())
    if (!recognized) sizes.set(half(size), (sizes.get(half(size)) ?? 0) + text.length);
  const body = [...sizes].reduce((a, b) => (b[1] > a[1] ? b : a), [0, 0])[0];
  const large = [...sizes.keys()].filter((size) => size >= body * 1.15).sort((a, b) => b - a);
  const levels = new Map(large.map((size, i) => [size, Math.min(i + 1, 6)]));
  return ({ text, size, recognized }) =>
    recognized || text.length > TITLE ? undefined : levels.get(half(size));
}

const blockOf = (
  p: PdfParagraph,
  heading: number | undefined,
  key: () => string,
): ContentBlock => ({
  _type: "block",
  _key: key(),
  style: heading ? `h${heading}` : "normal",
  ...(p.list && !heading ? { listItem: p.list, level: 1 } : {}),
  markDefs: [],
  children: [
    { _type: "span", _key: key(), text: heading ? p.text : (p.bare ?? p.text), marks: [] },
  ],
});

export function pdfDocument({ pages, titles: named }: PdfPages): ContentDocument {
  const titles = new Map(named);
  const levelOf = headingLevels(pages);
  return documentOf(
    pages.flatMap((page, i): SectionSource[] => {
      // a page of pictures only
      if (!page.length) return [];
      const blocks = (key: () => string) => page.map((p) => blockOf(p, levelOf(p), key));
      const heading = page.find(levelOf)?.text;
      return [
        {
          key: `page-${i + 1}`,
          title: titles.get(i + 1) ?? heading ?? String(i + 1),
          level: 1,
          place: { page: i + 1 },
          blocks,
          markdown() {
            let n = 0;
            return blocksToMarkdown(blocks(() => `${n++}`));
          },
        },
      ];
    }),
  );
}
