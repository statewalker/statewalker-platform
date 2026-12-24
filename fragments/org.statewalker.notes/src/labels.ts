// The Links panel's texts, by key, in English; the sidecar `org.statewalker.notes.l10n` gives the
// other languages under the same keys.

export const LABELS = {
  "links.label": "Links",
  "links.none": "Open a Markdown note to see what links to it.",
  "links.backlinks": "Links to this note",
  "links.links": "Links in this note",
  "links.mentions": "Named without a link",
  "links.empty": "None",
  "links.missing": "Not found",
  "links.more": "There may be more.",
  "links.loading": "Looking…",
} as const;
export type LabelKey = keyof typeof LABELS;
