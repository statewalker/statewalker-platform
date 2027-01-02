// What the Worker that reads a PDF (worker.ts) answers with, and how much it may read.

/** The most read of one PDF: bytes (it is read by ranges, ranges.ts of org.statewalker.ocr), pages, pieces of
 * text, paragraphs (the runtime makes the document of them, in its own time), milliseconds, and more of them for each MB, up to `longest`; the
 * file's storage may take `storage` more. A test lowers them. */
export const LIMITS = {
  size: 2 * 1024 * 1024 * 1024 - 1,
  pages: 5000,
  items: 500_000,
  paragraphs: 50_000,
  time: 10_000,
  perMB: 100,
  longest: 60_000,
  storage: 60_000,
};
export type Limits = typeof LIMITS;

/** The longest text read of one PDF, as of any document (system.files), and the longest title. */
export const MAX_TEXT = 2_000_000;
export const TITLE = 300;

export interface PdfParagraph {
  text: string;
  size: number;
  list?: "bullet" | "number";
  /** A list item's text without its sign; a heading keeps the whole. */
  bare?: string;
  /** Recognized in a picture of the page, or written in a field of it: its size says nothing. */
  recognized?: true;
}

export interface PdfPages {
  pages: PdfParagraph[][];
  /** The title the outline gives a page, by the page's number. */
  titles: [number, string][];
}
