// The viewers' texts, by key, in English; the sidecar `org.statewalker.office.l10n` gives the other
// languages under the same keys.

export const LABELS = {
  /** The language of the engines' own texts and of numbers: the language of this file. */
  "viewer.locale": "en",
  "viewer.loading": "Loading the file…",
  "viewer.failed": "The file could not be read.",
  "viewer.unreadable": "This file could not be shown: it is damaged, protected or not supported.",
  "viewer.tooLarge": "This file is too large to be shown.",
  "viewer.thumbnails": "Thumbnails",
  "viewer.zoomIn": "Zoom in",
  "viewer.zoomOut": "Zoom out",
  "viewer.zoom": "Zoom",
  "viewer.fitWidth": "Fit width",
  "viewer.fitPage": "Fit page",
  "viewer.page": "Page",
  "viewer.slide": "Slide",
  "viewer.previous": "Previous",
  "viewer.next": "Next",
  "viewer.comments": "Comments",
  "viewer.changes": "Tracked changes",
  "viewer.more": "More",
} as const;

export type LabelKey = keyof typeof LABELS;
