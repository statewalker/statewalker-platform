// Every text the client half shows, by key, in English. The history view translates them all
// (`labels` in its data model), so the client half draws in the interface language; the sidecar
// `org.statewalker.git.l10n` gives the other languages under the same keys.

export const TEXTS = {
  "view.title": "Git",
  "view.project": "Project",
  "view.pin": "Stay on this project",
  "view.refresh": "Refresh",
  "view.detached": "detached",
  "view.norepo": "This project is no repository yet.",
  "view.init": "Make it a repository",
  // changes
  "changes.tab": "Changes",
  "changes.clean": "Nothing to commit.",
  "changes.path": "Path",
  "changes.state": "State",
  "changes.restore": "Restore",
  "changes.message": "Commit message",
  "changes.commit": "Commit",
  "changes.diff": "Diff",
  "changes.compare": "Compare side by side",
  "changes.head": "Last commit",
  "changes.nodiff": "Select a changed file to see its diff.",
  // history
  "history.tab": "History",
  "history.empty": "No commits yet.",
  "history.commit": "Commit",
  "history.message": "Message",
  "history.author": "Author",
  "history.date": "Date",
  // branches
  "branches.tab": "Branches",
  "branches.current": "current",
  "branches.switch": "Switch",
  "branches.new": "New branch",
  "branches.create": "Create",
  // remotes
  "remotes.tab": "Remotes",
  "remotes.empty": "No remotes.",
  "remotes.push": "Push",
  "remotes.pull": "Pull",
  // checkpoints
  "checkpoints.tab": "Checkpoints",
  "checkpoints.empty": "No checkpoints yet: one is taken before each agent run.",
  "checkpoints.take": "Take a checkpoint",
  "checkpoints.restore": "Restore",
  "checkpoints.confirm":
    "Restore this checkpoint? The files go back as it holds them; a checkpoint of the present state is taken first.",
  "checkpoints.cancel": "Cancel",
  // states
  "state.added": "added",
  "state.changed": "staged",
  "state.modified": "modified",
  "state.removed": "removed",
  "state.missing": "deleted",
  "state.untracked": "new",
  "state.conflicting": "conflict",
} as const;

export type TextKey = keyof typeof TEXTS;

/** What the explorer shows of a changed file or a folder holding some (file-status.ts). */
export const FILES = {
  "files.changed": "Changed",
  "files.changed.text": "Changed since the last commit.",
  "files.new": "New",
  "files.new.text": "Not in a commit yet.",
  "files.conflict": "Conflict",
  "files.conflict.text": "Two versions of this file could not be merged.",
  "files.changes": "{count} changed",
  "files.changes.text": "Files not committed: {count}.",
  "files.conflicts": "{count} in conflict",
  "files.conflicts.text": "Files that could not be merged: {count}. Not committed in all: {all}.",
  "files.open": "Show in Git",
};
