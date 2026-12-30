// The project's files as one git operation sees them, each folder listed once. The server part
// reaches them through the runtime half, one call each, and git asks for the entries of a folder
// and the stats of its files several times over. So a folder's listing is kept, and answers `list`,
// `stats` and `exists` in it; what the operation writes is asked again. Only the folders git enters
// are listed, never the whole project ahead: `status` enters no ignored folder, and one such as
// `node_modules` holds more files than the rest. Apart from the listings, which every write drops,
// the folders met are kept until something is removed or moved: a checkout asks for each folder
// above each file it writes.

import type { FileInfo, FileStats, FilesApi, ListOptions } from "@statewalker/webrun-files";

const clean = (path: string) => `/${path.replace(/^\/+|\/+$/g, "")}`;
const above = (path: string) => path.slice(0, path.lastIndexOf("/")) || "/";

/** A folder's entries by their paths, in the order they are listed. */
type Entries = Map<string, FileInfo>;

/** `files` for one operation: each folder listed at most once, unless the operation writes in it. */
export function listedOnce(files: FilesApi): FilesApi {
  /** The folders listed so far, by their paths. */
  const folders = new Map<string, Entries>();
  /** Counts the writes: a listing that one overtook is not kept. */
  let writes = 0;
  /** What was met at a path, whether its folder is listed or not: a folder with its stats, or that
   * it is a file. */
  const met = new Map<string, FileStats>();
  const isFolder = (path: string) => met.get(clean(path))?.kind === "directory";
  /** Forgets what was met at `path`, in it, and above it: a storage may drop an emptied folder.
   * However it is spelled: on a storage that ignores case, `/Docs` is `/docs` too. */
  const unmeet = (path: string) => {
    const spelled = (name: string) => name.normalize("NFC").toLowerCase();
    const at = spelled(clean(path));
    for (const key of met.keys()) {
      const its = spelled(key);
      if (its === at || its.startsWith(`${at}/`) || at.startsWith(`${its}/`)) met.delete(key);
    }
  };
  const replacing = <T>(paths: string[], change: () => Promise<T>) => {
    paths.forEach(unmeet);
    return writing(paths, change).finally(() => paths.forEach(unmeet));
  };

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
      // (git lists a file to learn that it is no folder)
      if (met.get(at)?.kind === "file") return;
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
      if (!its) {
        const at = clean(path);
        const folder = met.get(at);
        if (folder?.kind === "directory") return folder;
        const before = writes;
        const stats = await files.stats(path);
        if (stats && before === writes) met.set(at, stats);
        else met.delete(at);
        return stats;
      }
      if (!its.entry) return undefined;
      const { name: _name, path: _path, ...stats } = its.entry;
      return stats as FileStats;
    },
    async exists(path) {
      const its = known(path);
      return its ? its.entry !== undefined : isFolder(path) || files.exists(path);
    },
    write: (path, content) =>
      isFolder(path)
        ? replacing([path], () => files.write(path, content))
        : writing([path], () => files.write(path, content)),
    mkdir: async (path) => {
      if (!isFolder(path)) await replacing([path], () => files.mkdir(path));
    },
    remove: (path) => replacing([path], () => files.remove(path)),
    move: (from, to) => replacing([from, to], () => files.move(from, to)),
    copy: (from, to) => replacing([from, to], () => files.copy(from, to)),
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
