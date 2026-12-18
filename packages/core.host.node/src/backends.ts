// PROTOTYPE: what a Node host adds: a project stored in a directory of the machine
// (`{ backend: "node", root: "/abs/dir" }`), and its watcher: `fs.watch` over the directory,
// recursive, reporting what changed outside the runtime in batches (statewalker-root#857).
// Imported by entry-node.ts (CellB on Node) and by the in-process host (apps/platform-model
// scripts/run.ts node, the tests).

import { watch } from "node:fs";
import { sep } from "node:path";
import { registerFilesBackend, registerFilesWatcher } from "@statewalker/core.app-runtime";
import { NodeFilesApi } from "@statewalker/webrun-files-node";

registerFilesBackend("node", ({ root }) => {
  if (!root) throw new Error('The "node" backend needs a root directory');
  return new NodeFilesApi({ rootDir: root });
});

/** How long changes gather before one batch is reported (ms). */
export const WATCH_BATCH_MS = 50;

registerFilesWatcher("node", ({ root }, _files, onChange) => {
  if (!root) return undefined;
  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watcher: ReturnType<typeof watch>;
  try {
    watcher = watch(root, { recursive: true, persistent: false });
  } catch {
    return undefined; // a platform where recursive watching is missing: the caller scans
  }
  watcher.on("change", (_event, name) => {
    if (name == null) return;
    pending.add(`/${String(name).split(sep).join("/")}`);
    timer ??= setTimeout(() => {
      timer = undefined;
      const paths = [...pending];
      pending.clear();
      onChange(paths);
    }, WATCH_BATCH_MS);
  });
  watcher.on("error", () => watcher.close());
  return () => {
    clearTimeout(timer);
    watcher.close();
  };
});
