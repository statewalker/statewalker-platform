// The files of every project by their paths, for a command that looks for some of them. A command that
// agents run takes them from here: `find-files`, whose answer is long, is not exposed to agents, so
// an agent's call could not run it.

import type { CommandScope } from "@statewalker/core.sdk";
import type { FilesApi } from "@statewalker/webrun-files";
import { locate } from "./ops.js";

/** How many files of a project are found at most. */
const FIND_LIMIT = 10_000;
/** How many folders are listed at once. */
const FIND_AT_ONCE = 16;

/** The files under `/`, folder by folder from the outside in, so that a large folder deep down
 * hides no file above it. Dot files and folders are left out, and installed packages. */
async function filePaths(
  files: Pick<FilesApi, "list">,
): Promise<{ paths: string[]; truncated: boolean }> {
  const paths: string[] = [];
  let folders = ["/"];
  while (folders.length) {
    const inner: string[] = [];
    for (let i = 0; i < folders.length; i += FIND_AT_ONCE) {
      const lists = await Promise.all(
        folders.slice(i, i + FIND_AT_ONCE).map(async (folder) => {
          const entries: { path: string; kind: string }[] = [];
          for await (const e of files.list(folder))
            if (!e.name.startsWith(".") && e.name !== "node_modules") entries.push(e);
          return entries;
        }),
      );
      for (const { path, kind } of lists.flat()) {
        if (kind === "directory") inner.push(path);
        else if (paths.length < FIND_LIMIT) paths.push(path.slice(1));
        else return { paths, truncated: true };
      }
    }
    folders = inner;
  }
  return { paths, truncated: false };
}

export interface ProjectPaths {
  uri: string;
  name: string;
  paths: string[];
  /** Whether the project has more files than these. */
  truncated: boolean;
  /** Its files could not be listed now, as its storage is out of reach: `paths` is empty for that. */
  unreachable?: true;
}

/** The files of the projects as the caller of `by` may see them. */
export const projectPaths = (
  by: Pick<CommandScope, "workspace" | "caller">,
): Promise<ProjectPaths[]> =>
  Promise.all(
    by.workspace.storages().map(async ({ root, title }) => {
      try {
        // as the caller: what is hidden from them is not listed
        return { uri: root, name: title, ...(await filePaths(locate(by, root).files)) };
      } catch (e) {
        // a storage out of reach (another browser's folder) hides no other project's files
        console.warn(`${root}: its files are not listed`, e);
      }
      return { uri: root, name: title, paths: [], truncated: false, unreachable: true as const };
    }),
  );
