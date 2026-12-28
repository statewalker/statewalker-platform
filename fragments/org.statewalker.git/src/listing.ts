// The project's files as one git operation sees them, listed once. The server part reaches them
// through the runtime half, one call each, and git asks for the entries of every folder and the
// stats of every file, several times over. So the project is listed once, in pages, and `list`,
// `stats` and `exists` are answered from that; what the operation writes is asked again.
// `git status` of 600 files makes 640 calls so, instead of 2,140 (statewalker/statewalker-root#1119).

import type { FileInfo, FileStats, FilesApi, ListOptions } from "@statewalker/webrun-files";

/** The most entries listed ahead: in a larger project each folder is listed when git enters it (it
 * enters no ignored one, such as `node_modules`). */
export const LISTED = 20_000;

const clean = (path: string) => `/${path.replace(/^\/+|\/+$/g, "")}`;
const above = (path: string) => path.slice(0, path.lastIndexOf("/")) || "/";

/** A folder's entries by their paths, in the order they are listed. */
type Entries = Map<string, FileInfo>;

/** Every folder's entries, by its path; none when there are more than `most`. */
async function foldersOf(files: FilesApi, most: number): Promise<Map<string, Entries>> {
  const folders = new Map<string, Entries>([["/", new Map()]]);
  const entriesOf = (path: string) => {
    let entries = folders.get(path);
    if (!entries) {
      entries = new Map();
      folders.set(path, entries);
    }
    return entries;
  };
  let count = 0;
  for await (const entry of files.list("/", { recursive: true })) {
    if (++count > most) return new Map();
    const path = clean(entry.path);
    if (entry.kind === "directory") entriesOf(path);
    entriesOf(above(path)).set(path, entry);
  }
  return folders;
}

/** `files` for one operation: the whole of it listed `ahead`, or each folder at its first use. */
export async function listedOnce(
  files: FilesApi,
  { ahead, most = LISTED }: { ahead: boolean; most?: number },
): Promise<FilesApi> {
  const folders = ahead ? await foldersOf(files, most) : new Map<string, Entries>();
  /** Counts the writes: a listing that one overtook is not kept. */
  let writes = 0;

  /** Forgets what a write at `path` changes: the listings of the folders above it, and those of
   * what was in it. */
  const forget = (path: string) => {
    writes++;
    const at = clean(path);
    const isFile = folders.get(above(at))?.get(at)?.kind === "file";
    if (!isFile)
      for (const folder of folders.keys())
        if (folder === at || folder.startsWith(`${at}/`)) folders.delete(folder);
    for (let up = at; up !== "/"; ) {
      up = above(up);
      folders.delete(up);
    }
  };
  const writing = async <T>(paths: string[], write: () => Promise<T>): Promise<T> => {
    paths.forEach(forget);
    try {
      return await write();
    } finally {
      paths.forEach(forget);
    }
  };
  /** The entry at `path`, if its folder is listed: undefined in `entry` when it is not there. */
  const known = (path: string) => {
    const at = clean(path);
    const entries = at === "/" ? undefined : folders.get(above(at));
    return entries && { entry: entries.get(at) };
  };

  const listed: FilesApi = {
    read: (path, options) => files.read(path, options),
    async *list(path: string, options?: ListOptions) {
      if (options && Object.values(options).some((v) => v !== undefined)) {
        yield* files.list(path, options);
        return;
      }
      const at = clean(path);
      let entries = folders.get(at);
      if (!entries) {
        const before = writes;
        entries = new Map();
        for await (const entry of files.list(path)) entries.set(clean(entry.path), entry);
        if (before === writes) folders.set(at, entries);
      }
      yield* entries.values();
    },
    async stats(path) {
      const its = known(path);
      if (!its) return files.stats(path);
      if (!its.entry) return undefined;
      const { name: _name, path: _path, ...stats } = its.entry;
      return stats as FileStats;
    },
    async exists(path) {
      const its = known(path);
      return its ? its.entry !== undefined : files.exists(path);
    },
    write: (path, content) => writing([path], () => files.write(path, content)),
    mkdir: (path) => writing([path], () => files.mkdir(path)),
    remove: (path) => writing([path], () => files.remove(path)),
    move: (from, to) => writing([from, to], () => files.move(from, to)),
    copy: (from, to) => writing([from, to], () => files.copy(from, to)),
  };
  // `append` is optional in a FilesApi: git's reflogs use it where there is one
  const { append } = files as { append?: FilesApi["write"] };
  return append
    ? Object.assign(listed, {
        append: (path: string, content: Parameters<FilesApi["write"]>[1]) =>
          writing([path], () => append.call(files, path, content)),
      })
    : listed;
}
