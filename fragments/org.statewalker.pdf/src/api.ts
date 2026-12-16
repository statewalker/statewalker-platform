// The ID fragment's public contract, shared by its two halves: the component the runtime sends
// (views.ts) and the page draws (client.ts), with its props.

export const ID = "org.statewalker.pdf";

export const PDF_VIEWER = "PdfViewer";

export interface PdfViewerProps {
  uri: string;
  name: string;
}
