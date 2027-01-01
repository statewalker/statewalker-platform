// The comparison's texts, by key, in English; the sidecar `org.statewalker.compare.l10n` gives the
// other languages under the same keys.

export const LABELS = {
  "compare.now": "Now",
  "compare.loading": "Reading both versions…",
  "compare.previous": "Previous change",
  "compare.next": "Next change",
  "compare.count": "Changes: {count}",
  "compare.same": "Both versions are the same.",
  "compare.lineEnds": "Only the line endings differ.",
  "compare.encoding": "Both versions have the same text, in another encoding.",
  "compare.sameText":
    "Both versions have the same text. Formatting, images or other content may differ.",
  "compare.absent": "This version has no such file.",
  "compare.binary": "One of the versions has no text to compare.",
  "compare.too-large": "One of the versions is too large to compare.",
  "compare.unchanged": "$ unchanged lines",
} as const;

/** The texts of a comparison of folders. */
export const FOLDER_LABELS = {
  "folders.title": "Compare",
  "folders.left": "Left",
  "folders.base": "Base",
  "folders.right": "Right",
  "folders.base.none": "None: compare with the right folder",
  "folders.swap": "Swap left and right",
  "folders.refresh": "Compare again",
  "folders.name": "Name",
  "folders.loading": "Listing the files…",
  "folders.progress": "Comparing: {done} of {total}",
  "folders.filter": "Files shown",
  "folders.all": "All",
  "folders.conflict": "Conflicts",
  "folders.changed": "Changed",
  "folders.new": "New",
  "folders.deleted": "Deleted",
  "folders.same": "Same",
  "folders.only": "Only in {folder}",
  "folders.none": "No such files.",
  "folders.empty": "There are no files in these folders.",
  "folders.equal": "The folders are the same.",
  "folders.ignored": "Left out, as .gitignore says: {count}",
  "folders.more": "Compare its versions",
  "folders.base-left": "Base and left",
  "folders.base-right": "Base and right",
  "folders.sides": "Left and right",
  "state.same": "the same",
  "state.changed": "changed",
  "state.new": "new",
  "state.deleted": "deleted",
  "state.only": "only in {folder}",
  "state.conflict": "Conflict: both sides changed it",
  "state.merges": "Both sides changed it, in different places: git would merge it",
} as const;
export type FolderKey = keyof typeof FOLDER_LABELS;

/** What the explorer's menu and the question for a folder say. */
export const TEXTS = {
  "action.two": "Compare These Two Folders",
  "action.three": "Compare These Three Folders",
  "action.with": "Compare With…",
  "with.title": "Compare {folder}",
  "with.message":
    "Give the other folder by its path. To choose folders in the files instead, select two or three of them and open their menu.",
  "with.other": "Compare with",
  "with.typed": "Or type the path of another folder",
  "with.base": "The version both come from (optional)",
  "with.base.help": "Then each file says which side changed it, and which files are in conflict.",
  "with.missing": "There is no folder {folder}",
  "with.do": "Compare",
  cancel: "Cancel",
} as const;

export type LabelKey = keyof typeof LABELS;
