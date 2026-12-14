// The PDF fragment's public contract, shared by its two halves: the component the runtime sends
// (views.ts) and the page draws (client.ts), with its props.

export const PDF = "org.example.pdf";

export const PDF_VIEWER = "PdfViewer";

export interface PdfViewerProps {
  uri: string;
  name: string;
}
