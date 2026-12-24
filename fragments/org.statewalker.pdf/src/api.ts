// The ID fragment's public contract, shared by its two halves: the component the runtime sends
// (views.ts) and the page draws (client.ts), with its props.

import { declare } from "@statewalker/core.sdk";
import type { UnreadableReason } from "@statewalker/system.files/api";
import type { Limits, PdfPages } from "./pages.js";

export const ID = "org.statewalker.pdf";
const { adapter } = declare(ID);

export const PDF_VIEWER = "PdfViewer";

export interface PdfViewerProps {
  uri: string;
  name: string;
}

/** A PDF's text, or why there is none. */
export type PdfText = PdfPages | { reason: UnreadableReason };

/** The fragment's own gateway to its server part, reached as the runtime. */
export interface PdfReaderApi {
  read(bytes: Uint8Array, limits?: Partial<Limits>): Promise<PdfText>;
}
export const PdfReader = adapter<PdfReaderApi>("reader");
