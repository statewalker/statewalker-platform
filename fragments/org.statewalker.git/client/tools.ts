// What the panel gives the page while it is the view in front (core.shell.browser's
// `usePanelTools`): the repository's commands, as buttons under the menu bar and in a menu of
// their own there.

import type { EditorTool } from "@statewalker/core.sdk/client";
import type { TextKey } from "../src/texts.js";

/** What can be done with the repository shown now. */
export interface Can {
  /** Undefined: not known yet; false: the folder is no repository. */
  repository?: boolean;
  /** There is something to commit, and no conflict. */
  commit: boolean;
  staged: boolean;
  changes: boolean;
  merging: boolean;
  /** Its remote; `published`: the branch follows a branch there. */
  remote?: string;
  published: boolean;
  /** An operation runs. */
  busy: boolean;
}

export type Does =
  | "init"
  | "clone"
  | "commit"
  | "stage"
  | "unstage"
  | "discard"
  | "abort"
  | "sync"
  | "fetch"
  | "pull"
  | "push"
  | "branches"
  | "addRemote"
  | "exportBundle"
  | "importBundle"
  | "checkpoint"
  | "refresh";

type Text = (key: TextKey, english: string) => string;

export function toolsOf(can: Can, t: Text, run: (does: Does) => void): EditorTool[] {
  const tool = (id: Does, label: string, group: string, more: Partial<EditorTool> = {}) => ({
    id: `git.${id}`,
    label,
    group,
    menu: "git",
    ...more,
    enabled: more.enabled !== false && !can.busy,
    run: () => run(id),
  });
  if (can.repository === undefined) return [];
  const refresh = tool("refresh", t("view.refresh", "Refresh"), "more", { menuOnly: true });
  const checkpoint = tool("checkpoint", t("checkpoints.take", "Take a checkpoint"), "more", {
    menuOnly: true,
  });
  const clone = tool("clone", t("view.cloneOpen", "Clone a repository…"), "more", {
    menuOnly: true,
  });
  const importBundle = tool("importBundle", t("bundle.importOpen", "Import from Bundle…"), "more", {
    menuOnly: true,
  });
  if (!can.repository)
    return [
      tool("init", t("view.init", "Make it a repository"), "make", { icon: "git-branch" }),
      { ...clone, icon: "download", group: "make", menuOnly: false },
      { ...importBundle, group: "make" },
      checkpoint,
      refresh,
    ];
  const remote = { enabled: !!can.remote && !can.merging };
  return [
    tool("commit", t("changes.commit", "Commit"), "commit", {
      icon: "git-commit",
      key: "Ctrl+Enter",
      enabled: can.commit,
    }),
    tool("stage", t("changes.stageAll", "Stage all"), "commit", {
      icon: "plus",
      enabled: can.changes,
    }),
    tool("unstage", t("changes.unstageAll", "Unstage all"), "commit", {
      icon: "minus",
      enabled: can.staged,
    }),
    tool("discard", t("changes.discardAll", "Discard all changes"), "commit", {
      menuOnly: true,
      enabled: can.changes,
    }),
    tool(
      "sync",
      can.remote && !can.published
        ? t("sync.publish", "Publish branch")
        : t("sync.synchronize", "Synchronize"),
      "remote",
      { icon: can.remote && !can.published ? "upload" : "refresh-cw", ...remote },
    ),
    tool("fetch", t("sync.fetch", "Fetch"), "remote", { menuOnly: true, enabled: !!can.remote }),
    tool("pull", t("sync.pull", "Pull"), "remote", { icon: "arrow-down", ...remote }),
    tool("push", t("sync.push", "Push"), "remote", { icon: "arrow-up", ...remote }),
    tool("addRemote", t("remotes.new", "Add a remote…"), "remote", { menuOnly: true }),
    tool("branches", t("branches.open", "Branches…"), "branch", { icon: "git-branch" }),
    ...(can.merging ? [tool("abort", t("merge.abort", "Abort"), "branch", { icon: "x" })] : []),
    clone,
    tool("exportBundle", t("bundle.exportOpen", "Export as Bundle…"), "more", { menuOnly: true }),
    importBundle,
    checkpoint,
    refresh,
  ];
}
