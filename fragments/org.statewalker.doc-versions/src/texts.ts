// Every text the client half shows, by key, in English. The versions view translates them all
// (`labels` in its data model), so the client half draws in the interface language; the sidecar
// `org.statewalker.doc-versions.l10n` gives the other languages under the same keys.

export const TEXTS = {
  "view.title": "Versions",
  "view.refresh": "Refresh",
  "view.changed": "The document changed since its last version.",
  // versions
  "versions.empty": "No versions yet.",
  "versions.number": "Version",
  "versions.message": "Message",
  "versions.author": "Author",
  "versions.date": "Date",
  "versions.placeholder": "What changed",
  "versions.save": "Save a version",
  "versions.compare": "Compare",
  "versions.beside": "Side by side",
  "versions.now": "Now",
  "versions.reconstruct": "Reconstruct",
  "versions.restore": "Restore",
  "versions.confirm":
    "Restore this version? The document goes back as it holds it; a version of the present state is saved first.",
  "versions.cancel": "Cancel",
  // comparison
  "compare.title": "Changes",
  "compare.none": "No part differs.",
  "compare.pick": "Select two versions to compare their parts.",
  "compare.part": "Part",
  "compare.change": "Change",
  "compare.size": "Size",
  "compare.diff": "Diff",
  "compare.nodiff": "Select a part to see its diff.",
  "change.added": "added",
  "change.removed": "removed",
  "change.modified": "modified",
} as const;

export type TextKey = keyof typeof TEXTS;

/** What the explorer shows of a document with versions (file-info.ts). */
export const FILES = {
  "files.versions": "Versions",
  "files.changed": "Not saved",
  "files.changed.text": "The document changed since its last version.",
  "files.open": "Show versions",
};
