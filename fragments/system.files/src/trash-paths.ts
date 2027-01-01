// Where a storage keeps what was deleted (trash.ts), by the paths of its FilesApi.

import type { FilesApi } from "@statewalker/webrun-files";
import { TRASH } from "./api.js";

export const TRASH_ROOT = `/${TRASH}`;
/** Whether a path of a storage is in its trash. */
export const inTrash = (path: string) => path === TRASH_ROOT || path.startsWith(`${TRASH_ROOT}/`);

/** `files` whose listings leave the trash out, unless the trash itself is listed: whoever reads a
 * whole storage (its links, its index, a check that all of it may be changed) finds what is there. */
export const withoutTrash = (files: FilesApi): FilesApi =>
  new Proxy(files, {
    get(target, key) {
      if (key === "list")
        return async function* (path: string, options?: { recursive?: boolean }) {
          const all = inTrash(path);
          for await (const e of target.list(path, options)) if (all || !inTrash(e.path)) yield e;
        };
      const own = Reflect.get(target, key, target);
      return typeof own === "function" ? own.bind(target) : own;
    },
  });
