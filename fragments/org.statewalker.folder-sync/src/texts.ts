// The texts the runtime writes, in the workspace's language.

export const TEXTS = {
  // on the folders and files, in the explorer
  "mark.folder": "Folder",
  "mark.name": "Synchronized with {folder}",
  "mark.at": "Last checked",
  "mark.never": "Not yet",
  "progress.looking": "Checking",
  "progress.syncing": "Synchronizing",
  "status.error": "Not synchronized",
  "status.error.text":
    "It is not synchronized with {folder}: {error}. It is tried again by itself.",
  "status.failed": "{count} not copied",
  "status.failed.text":
    "Files that could not be copied: {count}. They are tried again at the next check.",
  "status.conflicts": "Conflicts: {count}",
  "status.conflicts.text":
    "Files that differ between the folders, to choose a version of: {count}.",
  "status.deleted": "Deleted: {count}",
  "status.deleted.text":
    "Files deleted together in one of the folders: {count}. They are kept in the other until you choose.",
  "status.left.text": "Files not copied, because fewer people may read them: {count}.",
  "file.conflict": "Conflict",
  "file.conflict.text": "It is not the same here and in {folder}. Choose a version.",
  "file.kinds.text": "It is a file in one folder and a folder in the other. Rename one of them.",
  "file.failed": "Not copied",
  "action.with": "Synchronize With…",
  "action.two": "Synchronize These Two Folders",
  "action.now": "Synchronize Now",
  "action.stop.with": "Stop Synchronizing with {folder}",
  "action.show": "Synchronized Folders",
  "action.compare": "Compare the Two Versions",
  "action.keep.this": "Keep This Version",
  "action.keep.other": "Keep the Other Version",
  // the dialog
  "with.title": "Synchronize “{folder}”",
  "with.message":
    "The files of both folders are kept the same from now on, both ways. Nothing is overwritten now: files that differ are yours to choose from. The versions of a document stay with the document they were saved for: its copy starts its own.",
  "with.storage": "Storage",
  "with.folder": "Folder in it",
  "with.folder.help": "It is made if it is missing. Empty: the whole storage.",
  "with.do": "Synchronize",
  cancel: "Cancel",
  // the view
  "view.none":
    "No folder is synchronized. Two folders of this workspace, on any of its storages, are kept the same here: choose Synchronize With… in a folder's menu in the explorer.",
  "view.none.server":
    "For a folder on another machine there is another view, “Sync with Another Server”.",
  "view.none.read": "No folder is synchronized.",
  "view.waiting": "Waiting for the first check",
  "view.looking": "Checking the files",
  "view.syncing": "Synchronizing: {done} of {total}",
  "view.error": "Not synchronized: {error}",
  "view.synced": "The same. Files: {files}",
  "view.attention": "Files the same: {files}",
  "view.now": "Synchronize Now",
  "view.stop": "Stop",
  "view.conflict": "{path} is not the same in the two folders",
  "view.compare": "Compare",
  "view.version": "{folder}: {date}, {size}",
  "view.version.newer": "{folder}: {date}, {size}, the newer one",
  "view.kinds": "{path} is a file in one folder and a folder in the other",
  "view.more": "And {count} more: they are marked in the explorer.",
  "view.keep": "Keep the One in {folder}",
  "view.deleted": "Files deleted together in {folder}: {count}. Delete them in {other} too?",
  "view.deleted.delete": "Delete Them Too",
  "view.deleted.restore": "Bring Them Back",
  "view.failed": "{path}: {error}",
  // the notifications
  "notice.error": "{a} and {b} are not synchronized: {error}",
  "notice.conflicts": "{a} and {b}: files that differ, to choose a version of: {count}",
  "notice.same": "{a} and {b} are the same now, and are kept so. Files: {count}",
  "stop.title": "Stop synchronizing {a} and {b}?",
  "stop.message": "Both keep their files. A later change in one no longer reaches the other.",
  "stop.yes": "Stop Synchronizing",
  "notice.stopped": "{a} and {b} are no longer synchronized. Both keep their files.",
  "notice.deleted": "{a} and {b}: files deleted together, waiting for your choice: {count}",
  "notice.failed": "{a} and {b}: files that could not be copied: {count}",
  "notice.show": "Show",
} as const;
export type TextKey = keyof typeof TEXTS;
/** A text in the interface language, `{name}` filled from `vars`. */
export type Say = (key: TextKey, vars?: Record<string, unknown>) => string;
