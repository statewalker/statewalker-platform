// The viewer's texts, by key, in English; the sidecar `org.statewalker.pdf.l10n` gives the other
// languages under the same keys. The viewers' frame (org.statewalker.office) asks for its own
// among them.

export const LABELS = {
  "viewer.loading": "Loading the file…",
  "viewer.failed": "The file could not be read.",
  "viewer.unreadable": "This file could not be shown: it is damaged or not supported.",
  "viewer.tooLarge": "This file is too large to be shown.",
  "viewer.thumbnails": "Thumbnails",
  "viewer.zoomIn": "Zoom in",
  "viewer.zoomOut": "Zoom out",
  "viewer.zoom": "Zoom",
  "viewer.fitWidth": "Fit width",
  "viewer.fitPage": "Fit page",
  "viewer.page": "Page",
  "viewer.previous": "Previous",
  "viewer.next": "Next",
  "viewer.previousPage": "Previous page",
  "viewer.nextPage": "Next page",
  "viewer.actualSize": "Actual size",
  "viewer.more": "More",
  "viewer.rotate": "Rotate",
  "viewer.copy": "Copy Text",
  "viewer.find": "Find",
  "viewer.findPrevious": "Previous match",
  "viewer.findNext": "Next match",
  "viewer.notFound": "Not found",
  "viewer.locked": "This file is protected by a password.",
  "viewer.wrongPassword": "This is not its password.",
  "viewer.password": "Password",
  "viewer.open": "Open",
  "viewer.clearAreas": "Clear",
  "viewer.areasHint": "Draw boxes on the pages. Click one to remove it.",
  "viewer.linesHint": "Draw on the page",
  "viewer.undoLine": "Remove the last line",
} as const;

export type LabelKey = keyof typeof LABELS;
