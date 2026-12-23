// The office fragment's public contract: types and tokens only.

export const ID = "org.statewalker.office";

/** The viewers' components, drawn by the client half (client/client.tsx). Each shows the file named
 * by the view's `uri`, its bytes read through the runtime's content route. */
export const DOCUMENT_VIEWER = "OfficeDocumentViewer";
export const SHEET_VIEWER = "OfficeSheetViewer";
export const SLIDES_VIEWER = "OfficeSlidesViewer";
