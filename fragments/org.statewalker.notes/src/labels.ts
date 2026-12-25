// The texts of the Links, Tags and Map panels, by key, in English; the sidecar `org.statewalker.notes.l10n` gives the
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
  "tags.label": "Tags",
  "tags.none": "Open a file to see the tags of its project.",
  "tags.empty": "No tags yet. Write #tag in a note, or tags: in its properties.",
  "map.label": "Map of links",
  "map.none": "Open a Markdown note to see the notes around it.",
  "map.alone": "No note links to this one, and it links to none.",
} as const;
export type LabelKey = keyof typeof LABELS;
