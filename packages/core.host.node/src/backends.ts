// PROTOTYPE: what a Node host adds: a project stored in a directory of the machine
// (`{ backend: "node", root: "/abs/dir" }`), and its watcher: `fs.watch` over the directory,
// recursive, reporting what changed outside the runtime in batches (statewalker-root#857).
// Imported by entry-node.ts (CellB on Node) and by the in-process host (an application's
// `scripts/run.ts node`, the tests).

import { watch } from "node:fs";
import { opendir, stat, statfs } from "node:fs/promises";
import { join, sep } from "node:path";
import {
  registerFilesBackend,
  registerFilesWatcher,
  registerHostRoom,
} from "@statewalker/core.sdk/files";
import type { ListOptions } from "@statewalker/webrun-files";
import { normalizePath } from "@statewalker/webrun-files";
import { NodeFilesApi } from "@statewalker/webrun-files-node";

/** What says that a folder is not there, or is none. */
const ABSENT = new Set(["ENOENT", "ENOTDIR", "ELOOP"]);

/** A directory of this machine. `NodeFilesApi` lists a folder that it cannot read as an empty one;
 * whoever asks for all that is under it (to copy it, to keep another folder the same) would lose its
 * files. So that question fails here. A folder below the one asked about is still left out, and so is
 * one listed alone: what walks a disk folder by folder goes on past it. */
class DiskFiles extends NodeFilesApi {
  readonly #root: string;
  constructor(root: string) {
    super({ rootDir: root });
    this.#root = root;
  }
  override async *list(path: string, options?: ListOptions) {
    if (options?.recursive) await this.#readable(join(this.#root, normalizePath(path)));
    yield* super.list(path, options);
  }
  async #readable(folder: string) {
    try {
      await (await opendir(folder)).close();
      // (a folder may tell its names, and nothing of what they name: its own "." neither)
      await stat(`${folder}${sep}.`);
    } catch (e) {
      if (!ABSENT.has((e as NodeJS.ErrnoException).code ?? "")) throw e;
    }
  }
}

registerFilesBackend("node", ({ root }) => {
  if (!root) throw new Error('The "node" backend needs a root directory');
  return new DiskFiles(root);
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

/** The variable a server names its objects' directory in, for its free space (`registerHostRoom`). */
export const DATA_DIR = "STATEWALKER_DATA";

/** What is free on the disk that holds `dir`, for a user without privileges. */
export const roomIn = async (dir: string): Promise<number> => {
  const { bavail, bsize } = await statfs(dir);
  return bavail * bsize;
};

registerHostRoom(async () => {
  const dir = process.env[DATA_DIR];
  return dir ? roomIn(dir) : undefined;
});
