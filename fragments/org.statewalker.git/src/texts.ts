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
  "view.clone": "Clone",
  "view.cloneUrl": "Repository address (https://…)",
  "view.more": "More actions",
  // the remote
  "sync.sync": "Synchronize",
  "sync.publish": "Publish branch",
  "sync.fetch": "Fetch",
  "sync.pull": "Pull",
  "sync.push": "Push",
  "sync.in-step": "In step with {remote}",
  "sync.apart": "{ahead} to push, {behind} to pull",
  "sync.busy": "Working…",
  // changes
  "changes.tab": "Changes",
  "changes.staged": "Staged changes",
  "changes.conflicts": "Conflicts",
  "changes.clean": "Nothing to commit.",
  "changes.message": "Commit message",
  "changes.commit": "Commit",
  "changes.commitAll": "Commit all",
  "changes.commitStaged": "Commit staged",
  "changes.amend": "Amend the last commit",
  "changes.diff": "Diff",
  "changes.stage": "Stage",
  "changes.stageAll": "Stage all",
  "changes.unstage": "Unstage",
  "changes.unstageAll": "Unstage all",
  "changes.discard": "Discard changes",
  "changes.discardAll": "Discard all changes",
  "changes.edit": "Open file",
  "changes.head": "Last commit",
  // a merge under way
  "merge.under-way": "Merging {branch}",
  "merge.left": "Resolve the conflicts, then commit.",
  "merge.ready": "Every conflict is resolved: commit to finish.",
  "merge.abort": "Abort",
  "merge.ours": "Keep ours",
  "merge.theirs": "Keep theirs",
  "merge.resolved": "Mark as resolved",
  // history
  "history.tab": "History",
  "history.empty": "No commits yet.",
  "history.of": "Of {path}",
  "history.all": "Show the whole history",
  "history.unpushed": "Not pushed yet",
  // branches
  "branches.tab": "Branches",
  "branches.current": "current",
  "branches.switch": "Switch to {name}",
  "branches.new": "New branch",
  "branches.create": "Create",
  "branches.merge": "Merge {name} into {current}",
  "branches.delete": "Delete {name}",
  "branches.remote": "On the remote",
  // remotes
  "remotes.tab": "Remotes",
  "remotes.empty": "No remotes.",
  "remotes.name": "Name",
  "remotes.url": "Address",
  "remotes.add": "Add",
  "remotes.remove": "Remove {name}",
  "remotes.confirm": "Remove the remote {name}? Its commits already here stay.",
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

/** What the explorer shows of a repository's folder and of the files in it, and the actions it
 * offers on them (file-status.ts). */
export const FILES = {
  "files.changed": "Changed",
  "files.changed.text": "Changed since the last commit.",
  "files.staged.text": "Changed, and staged for the next commit.",
  "files.new": "New",
  "files.new.text": "Not in a commit yet.",
  "files.added.text": "New, and staged for the next commit.",
  "files.conflict": "Conflict",
  "files.conflict.text": "Two versions of this file could not be merged.",
  "files.changes": "{count} changed",
  "files.changes.text": "Files not committed: {count}.",
  "files.conflicts": "{count} in conflict",
  "files.conflicts.text": "Files that could not be merged: {count}. Not committed in all: {all}.",
  "files.ignored": "Ignored",
  "files.ignored.text": "Left out of git by .gitignore.",
  "files.open": "Show in Git",
  // the mark on a repository's folder, and its box
  "mark.title": "Git: branch {branch}",
  "mark.detached": "Git: no branch, at {commit}",
  "mark.branch": "Branch",
  "mark.remote": "Remote",
  "mark.synchronized": "In step with {remote}",
  "mark.apart": "{ahead} to push and {behind} to pull ({remote})",
  "mark.unpublished": "This branch is not published",
  "mark.local": "No remote repository",
  "mark.changes": "Changes",
  "mark.clean": "Nothing to commit",
  "mark.merging": "Merging {branch}",
  "mark.last": "Last commit",
  "mark.at": "Made",
  "mark.none": "No commit yet",
  // the actions
  "action.menu": "Git",
  "action.show": "Open Git",
  "action.sync": "Synchronize",
  "action.publish": "Publish branch",
  "action.changes": "Open Changes",
  "action.stage": "Stage Changes",
  "action.unstage": "Unstage Changes",
  "action.discard": "Discard Changes…",
  "action.ours": "Resolve: Keep Ours",
  "action.theirs": "Resolve: Keep Theirs",
  "action.resolved": "Mark as Resolved",
  "action.history": "History",
  "action.ignore": "Add to .gitignore",
  "action.init": "Make a Git Repository",
};

/** The dialog that asks for a remote's token (remotes.ts). */
export const TOKEN = {
  "token.title": "Sign in to the remote repository",
  "token.message": "{remote} asks who you are.",
  "token.label": "Token",
  "token.help":
    "An access token made in your account there (GitHub: Settings, Developer settings). It is kept only until the application restarts.",
  "token.problem": "The remote refused this token.",
  "token.ok": "Sign in",
  "dialog.cancel": "Cancel",
};

/** The dialogs that ask before changes are lost (commands.ts). */
export const CONFIRM = {
  "discard.title": "Discard the changes in {name}?",
  "discard.titleAll": "Discard the changes in {count} files?",
  "discard.message":
    "Changed files go back to the last staged or committed version, new files are deleted. This cannot be undone.",
  "discard.ok": "Discard",
  "branch.title": "Delete the branch {name}?",
  "branch.message": "It has commits no other branch has: they are lost with it.",
  "branch.ok": "Delete branch",
  "abort.title": "Abort the merge?",
  "abort.message":
    "The files go back to what they were before the merge. What you did to resolve the conflicts is lost.",
  "abort.ok": "Abort merge",
  "dialog.cancel": "Cancel",
};
