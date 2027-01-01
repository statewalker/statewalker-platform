// The PDF fragment's public contract, shared by its halves.

import { declare } from "@statewalker/core.sdk";
import type { LentFile } from "@statewalker/fragment.ocr/ranges";
import type { UnreadableReason } from "@statewalker/system.files/api";
import type { Limits, PdfPages } from "./pages.js";

export const ID = "org.statewalker.pdf";
const { adapter } = declare(ID);

/** The viewer's component, drawn by the client half (client/client.tsx). It shows the file named by
 * the view's `uri`, its bytes read through the runtime's content route. */
export const PDF_VIEWER = "PdfViewer";
/** The files it shows. */
export const PDF = "application/pdf";

/** A part of a page as it is shown, in points from its upper left corner. */
export interface Area {
  page: number;
  left: number;
  top: number;
  width: number;
  height: number;
}
/** A line drawn by hand on a page as it is shown: the x and y of its points, one after another, in
 * points from the page's upper left corner. */
export interface Line {
  page: number;
  points: number[];
}
/** What another fragment does with what a person draws on the pages of a PDF: the viewer has a
 * button for each tool when a fragment provides them on the workspace. */
export interface PageToolsApi {
  tools(): Promise<PageTool[]>;
}
export interface PageTool {
  /** What is drawn with it: boxes around parts of pages, or lines by hand. */
  draws: "boxes" | "lines";
  /** The button's text. */
  label: string;
  /** What can be done with what was drawn. */
  runs: PageRun[];
}
export interface PageRun {
  /** The text of its button. */
  label: string;
  /** The id of the command that does it: given the PDF as `file`, and the boxes as `areas` or the
   * lines as `strokes`. It is run as the person who drew them, with `choose`, so that it asks what
   * else it has to know. */
  command: string;
  /** It takes a single box. */
  one?: boolean;
}
export const PageTools = adapter<PageToolsApi>("page-tools");

/** A PDF's text, or why there is none. */
export type PdfText = PdfPages | { reason: UnreadableReason };

/** The fragment's own gateway to its server part, reached as the runtime. */
export interface PdfReaderApi {
  read(file: LentFile, limits?: Partial<Limits>): Promise<PdfText>;
}
export const PdfReader = adapter<PdfReaderApi>("reader");

/** The text of a PDF for other fragments, a part of its own for each page; a scanned page has none. */
export interface PdfTextsApi {
  /** Undefined: there is no such file. Who may read it is for the one who asks to check. */
  read(uri: string): Promise<PdfText | undefined>;
}
export const PdfTexts = adapter<PdfTextsApi>("texts");
