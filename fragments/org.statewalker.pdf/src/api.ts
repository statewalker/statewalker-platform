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

/** A PDF's text, or why there is none. */
export type PdfText = PdfPages | { reason: UnreadableReason };

/** The fragment's own gateway to its server part, reached as the runtime. */
export interface PdfReaderApi {
  read(file: LentFile, limits?: Partial<Limits>): Promise<PdfText>;
}
export const PdfReader = adapter<PdfReaderApi>("reader");
