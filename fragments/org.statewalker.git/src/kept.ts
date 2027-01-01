// Histories kept in the workspace (statewalker/statewalker-platform#806): a browser lets no page
// write in a `.git` of a folder of the person's computer, so a repository made in such a folder has
// its `.git` in the fragment's own instance, and git works on both as on one folder. In the server
// part. The folder itself holds no `.git`: a bundle takes the history out.
//
//   /<storage>/<path>/HEAD, config, objects/…     `storage`: the picked folder's own key, whatever
//                                                 the mount is called; `path`: the project's in it

import type { FileInfo, FileStats, FilesApi, ListOptions } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { GIT_DIR } from "./project.js";

/** The instance's storage of them. */
export const HISTORIES = { backend: "sqlite", root: "histories" } as const;

/** Where a project's history may be kept: its storage's key, and its folder's path in it. */
export interface KeptAt {
  storage: string;
  path: string;
}

const AT = `/${GIT_DIR}`;
const storageAt = (storage: string) => `/${encodeURIComponent(storage)}`;
// (the storage's root has no name of its own)
const folderAt = ({ storage, path }: KeptAt) =>
  `${storageAt(storage)}/${encodeURIComponent(path || "/")}`;
const clean = (path: string) => `/${path.replace(/^\/+|\/+$/g, "")}`;

/** A project's files, its `.git` the one kept in `histories`: there once something is in it. */
class WithHistory extends CompositeFilesApi {
  readonly #histories: FilesApi;
  readonly #folder: string;

  constructor(files: FilesApi, histories: FilesApi, folder: string) {
    super(files);
    this.#histories = histories;
    this.#folder = folder;
    this.mount(AT, histories, folder);
  }

  override async exists(path: string): Promise<boolean> {
    return clean(path) === AT ? this.#histories.exists(this.#folder) : super.exists(path);
  }

  override async stats(path: string): Promise<FileStats | undefined> {
    return clean(path) === AT ? this.#histories.stats(this.#folder) : super.stats(path);
  }

  override async *list(path: string, options?: ListOptions): AsyncIterable<FileInfo> {
    const made = clean(path) !== "/" || (await this.exists(AT));
    for await (const entry of super.list(path, options)) if (made || entry.path !== AT) yield entry;
  }

  /** The history itself may go: a repository that was not made whole. */
  override async remove(path: string): Promise<boolean> {
    return clean(path) === AT ? this.#histories.remove(this.#folder) : super.remove(path);
  }
}

/** `files` with the history kept for them. A repository the folder holds itself, made there by
 * another program, stays the one that is worked on, unless one is kept here already. */
export async function withHistory(
  files: FilesApi,
  histories: FilesApi,
  at: KeptAt,
): Promise<FilesApi> {
  const folder = folderAt(at);
  if (!(await histories.exists(`${folder}/HEAD`)) && (await files.exists(AT))) return files;
  return new WithHistory(files, histories, folder);
}

/** The paths of the folders of `storage` whose history is kept. */
export async function historiesOf(histories: FilesApi, storage: string): Promise<string[]> {
  const paths: string[] = [];
  const at = storageAt(storage);
  if (!(await histories.exists(at))) return paths;
  for await (const { name } of histories.list(at)) {
    if (!(await histories.exists(`${at}/${name}/HEAD`))) continue;
    const path = decodeURIComponent(name);
    paths.push(path === "/" ? "" : path);
  }
  return paths;
}

/** The folder at `from` moved to `to`: its history, and those of the folders in it, follow. One that
 * another folder left at `to` is replaced, as its folder was. */
export async function moveHistories(histories: FilesApi, from: KeptAt, to: KeptAt): Promise<void> {
  for (const path of await historiesOf(histories, from.storage)) {
    if (path !== from.path && !path.startsWith(`${from.path}/`)) continue;
    const target = { storage: to.storage, path: to.path + path.slice(from.path.length) };
    await histories.remove(folderAt(target));
    await histories.mkdir(storageAt(to.storage));
    await histories.move(folderAt({ storage: from.storage, path }), folderAt(target));
  }
}
