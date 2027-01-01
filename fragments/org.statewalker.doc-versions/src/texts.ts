// Every text the client half shows, by key, in English. The versions view translates them all
// (`labels` in its data model), so the client half draws in the interface language; the sidecar
// `org.statewalker.doc-versions.l10n` gives the other languages under the same keys.

export const TEXTS = {
  "view.title": "Versions",
  "view.changed": "Changed since the last version.",
  "view.same": "Nothing changed since the last version.",
  "view.unsaved":
    "The document has changes that are not saved in its file yet. Saving a version or comparing one with the document saves them first.",
  "view.closed":
    "The document has changes you have not saved, and it is closed. Open it again to save them.",
  "view.open": "Open the Document",
  "view.saveFirst": "The document could not be saved. Look at what it asks, then try again.",
  "view.unreadable":
    "This file isn't a readable document now. Its earlier versions are still here.",
  "view.empty":
    "No versions yet. Save one, and later changes to the document are kept as versions too.",
  "view.copied": "Saved as {name}.",
  // versions
  "versions.number": "Version {n}",
  "versions.placeholder": "Name (optional)",
  "versions.save": "Save a version",
  "versions.auto": "Saved automatically",
  "versions.before": "Before version {n} was restored",
  "versions.restored": "Version {n} restored",
  "versions.more": "More",
  "versions.compare": "Compare with the document now",
  "versions.previous": "Compare with the version before",
  "versions.with": "Compare with…",
  "versions.pick": "Choose the version to compare with {name}.",
  "versions.name": "Name…",
  "versions.name.label": "Name of the version",
  "versions.name.hint": "A named version is never removed.",
  "versions.copy": "Save a copy",
  "versions.download": "Download",
  "versions.restore": "Restore…",
  "versions.restore.title": "Restore {name}?",
  "versions.restore.text":
    "The document goes back to this version. Its present state is saved as a version first, so you can undo this.",
  "versions.restore.run": "Restore",
  "versions.cancel": "Cancel",
} as const;

export type TextKey = keyof typeof TEXTS;

/** What the explorer shows of a document with versions (file-info.ts). */
export const FILES = {
  "files.versions": "Version",
  "files.show": "Versions…",
  "files.save": "Save a Version…",
  "files.changed": "Changed",
  "files.changed.text": "The document changed since its last version.",
  "files.open": "Show versions",
};
