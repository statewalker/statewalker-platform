// Which files an agent opens with its own tools and its shell (statewalker/statewalker-platform#976):
// the harness reads them all through the files its turn is given, so they are written down there.
// What the application's commands read is in their calls and answers.

import { childUri, type Workspace } from "@statewalker/core.sdk";
import type { FilesApi, ReadOptions } from "@statewalker/webrun-files";
import { fewOf } from "./api.js";

/** `files`, telling `read` the path of each file whose content is given, before it is, and of what was
 * copied. */
export function watched(files: FilesApi, read: (path: string) => Promise<void>): FilesApi {
  const transfer = (how: "copy" | "move") => async (from: string, to: string) => {
    const taken: string[] = [];
    if ((await files.stats(from))?.kind === "directory") {
      for await (const { kind, path } of files.list(from, { recursive: true }))
        if (kind === "file") taken.push(path);
    } else taken.push(from);
    for (const path of taken) await read(path);
    return files[how](from, to);
  };
  return new Proxy(files, {
    get(target, key) {
      if (key === "read")
        return async function* (path: string, options?: ReadOptions) {
          let told = false;
          for await (const block of target.read(path, options)) {
            if (!told) await read(path);
            told = true;
            yield block;
          }
        };
      if (key === "copy" || key === "move") return transfer(key);
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** What was read in each conversation of a workspace's members since its last turn that ended: a
 * turn that failed, or went on after it was given up, is told with the next one. */
const opened = new WeakMap<Workspace, Map<string, Set<string>>>();

/** The files read in the conversation `thread` of `user`. */
export function readsOf(workspace: Workspace, user: string, thread?: string) {
  const all = opened.get(workspace) ?? new Map<string, Set<string>>();
  opened.set(workspace, all);
  const key = JSON.stringify([user, thread]);
  return {
    /** Writes down a path of the agent's files, and answers its URI: a first-level folder is a
     * storage. */
    add(path: string): string | undefined {
      const [name, ...rest] = path.split("/").filter((part) => part && part !== ".");
      const mount = workspace.mounts().find((m) => m.name === name);
      // the agent's scratch folder is no one's
      if (!mount) return undefined;
      const uris = all.get(key) ?? new Set<string>();
      all.set(key, uris);
      const uri = rest.length ? childUri(mount.root, rest.join("/")) : mount.root;
      uris.add(uri);
      return uri;
    },
    /** Those of the turn that ended, forgotten here. */
    take(): string[] {
      const uris = all.get(key) ?? [];
      all.delete(key);
      return fewOf(uris);
    },
  };
}
