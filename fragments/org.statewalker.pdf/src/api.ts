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
/** What another fragment does with areas that a person marks on the pages of a PDF: the viewer has a
 * button for it when one provides it on the workspace. */
export interface AreaToolApi {
  /** The button's text, and that of what is then done with the areas. */
  labels(): Promise<{ mark: string; run: string }>;
  /** The id of the command that does it: given the PDF as `file`, and the `areas`. It is run as the
   * person who marked them, with `choose`, so that it asks what else it has to know. */
  command: string;
}
export const AreaTool = adapter<AreaToolApi>("area-tool");

/** A PDF's text, or why there is none. */
export type PdfText = PdfPages | { reason: UnreadableReason };

/** The fragment's own gateway to its server part, reached as the runtime. */
export interface PdfReaderApi {
  read(file: LentFile, limits?: Partial<Limits>): Promise<PdfText>;
}
export const PdfReader = adapter<PdfReaderApi>("reader");
