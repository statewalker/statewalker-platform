// A folder of the person's computer whose `.git` folders are kept in the workspace: a browser lets no
// page write in a `.git` there (Chrome from 156 on). So the storage is the picked folder with the
// `.git`s of a second one laid over it, and whoever reads, moves, deletes or protects files finds
// them in their folders, as in any storage: a rename takes the history along, the trash holds it, a
// rule for `.git` holds. The kept storage has the same paths, and only what is in a `.git`.
//
// A `.git` that a program on the computer made is the folder's own, read there, unless one is kept at
// the same place already; what is written in it ends with the browser's refusal.

import {
  type FileInfo,
  type FileStats,
  type FilesApi,
  type ListOptions,
  mergeInPathOrder,
  normalizePath,
  type ReadOptions,
  removeMovedSource,
} from "@statewalker/webrun-files";

const GIT = ".git";
/** Where a kept `.git` goes whose folder was replaced by another one: never lost by a rename. */
const REPLACED = "/.replaced-git";

type Bytes = Iterable<Uint8Array> | AsyncIterable<Uint8Array>;
/** The storages this is laid over: clients of a FilesRpc, which append. */
type Appending = FilesApi & { append(path: string, content: Bytes): Promise<void> };

/** The storages that are a folder picked in a browser: served by the page, or opened by a runtime in
 * the browser itself. */
export const isPicked = (spec: { backend: string; handle?: string }) =>
  (spec.backend === "page-local" || spec.backend === "local") && !!spec.handle;

/** The storage of the `.git`s kept for the picked folder `handle`, whatever mounts show it. */
export const keptGitOf = (spec: { handle?: string }) => ({
  backend: "sqlite",
  root: `git-${spec.handle}`,
});

/** The outermost `.git` that `path` is or is in. */
function gitAt(path: string): string | undefined {
  const names = path.split("/");
  const at = names.indexOf(GIT);
  return at < 0 ? undefined : names.slice(0, at + 1).join("/");
}
const parentOf = (path: string) => path.slice(0, path.lastIndexOf("/")) || "/";

export class WithKeptGit implements FilesApi {
  readonly #folder: Appending;
  readonly #kept: Appending;
  /** The `.git`s known to be kept: asked once, until something moves or goes. */
  readonly #known = new Set<string>();

  constructor(folder: Appending, kept: Appending) {
    this.#folder = folder;
    this.#kept = kept;
  }

  async #isKept(git: string): Promise<boolean> {
    if (this.#known.has(git)) return true;
    const kept = await this.#kept.exists(git);
    if (kept) this.#known.add(git);
    return kept;
  }

  /** The storage that holds `path`; undefined when it is in a `.git` that neither has. */
  async #holding(path: string): Promise<Appending | undefined> {
    const git = gitAt(path);
    if (!git) return this.#folder;
    if (await this.#isKept(git)) return this.#kept;
    return (await this.#folder.exists(git)) ? this.#folder : undefined;
  }

  /** The storage to write `path` in: a new `.git` is kept, its folder made as any write makes it. */
  async #writing(path: string): Promise<Appending> {
    const holding = await this.#holding(path);
    if (holding) return holding;
    await this.#folder.mkdir(parentOf(gitAt(path) as string));
    return this.#kept;
  }

  async *read(path: string, options?: ReadOptions): AsyncIterable<Uint8Array> {
    const at = normalizePath(path);
    yield* ((await this.#holding(at)) ?? this.#kept).read(at, options);
  }

  async write(path: string, content: Bytes): Promise<void> {
    const at = normalizePath(path);
    await (await this.#writing(at)).write(at, content);
  }

  async append(path: string, content: Bytes): Promise<void> {
    const at = normalizePath(path);
    await (await this.#writing(at)).append(at, content);
  }

  async mkdir(path: string): Promise<void> {
    const at = normalizePath(path);
    await (await this.#writing(at)).mkdir(at);
  }

  async stats(path: string): Promise<FileStats | undefined> {
    const at = normalizePath(path);
    return (await this.#holding(at))?.stats(at);
  }

  async exists(path: string): Promise<boolean> {
    const at = normalizePath(path);
    return (await (await this.#holding(at))?.exists(at)) ?? false;
  }

  async *list(path: string, options?: ListOptions): AsyncIterable<FileInfo> {
    const at = normalizePath(path);
    if (gitAt(at)) {
      const holding = await this.#holding(at);
      if (holding) yield* holding.list(at, options);
      return;
    }
    yield* mergeInPathOrder([this.#keptIn(at, options), this.#ownIn(at, options)]);
  }

  /** What is listed of the kept `.git`s in `folder`: those whose folder is still there. */
  async *#keptIn(folder: string, options: ListOptions = {}): AsyncIterable<FileInfo> {
    const shown = new Map<string, Promise<boolean>>();
    for await (const entry of this.#kept.list(folder, options)) {
      const git = gitAt(entry.path);
      if (!git) continue;
      const there = shown.get(git) ?? this.#folder.exists(parentOf(git));
      shown.set(git, there);
      if (await there) yield entry;
    }
  }

  /** What is listed of the folder itself, without a `.git` that a kept one stands for. */
  async *#ownIn(folder: string, options?: ListOptions): AsyncIterable<FileInfo> {
    const hidden = new Map<string, Promise<boolean>>();
    for await (const entry of this.#folder.list(folder, options)) {
      const git = gitAt(entry.path);
      if (git) {
        const kept = hidden.get(git) ?? this.#isKept(git);
        hidden.set(git, kept);
        if (await kept) continue;
      }
      yield entry;
    }
  }

  async remove(path: string): Promise<boolean> {
    const at = normalizePath(path);
    const holding = await this.#holding(at);
    if (!holding) return false;
    const removed = await holding.remove(at);
    this.#known.clear();
    if (removed && !gitAt(at) && (await this.#kept.exists(at))) await this.#kept.remove(at);
    return removed;
  }

  async move(source: string, target: string): Promise<boolean> {
    const [from, to] = [normalizePath(source), normalizePath(target)];
    if (from === to) return this.#folder.move(from, to);
    if (gitAt(from) || gitAt(to)) {
      const [held, into] = [await this.#holding(from), await this.#writing(to)];
      if (!held) return false;
      this.#known.clear();
      if (held === into) return held.move(from, to);
      if (!(await this.#carry(from, to))) return false;
      await removeMovedSource(this, from, to);
      return true;
    }
    const moved = await this.#folder.move(from, to);
    this.#known.clear();
    if (moved) await this.#follow(from, to, "move");
    return moved;
  }

  async copy(source: string, target: string): Promise<boolean> {
    const [from, to] = [normalizePath(source), normalizePath(target)];
    if (gitAt(from) || gitAt(to)) {
      const [held, into] = [await this.#holding(from), await this.#writing(to)];
      if (!held) return false;
      return held === into ? held.copy(from, to) : this.#carry(from, to);
    }
    const copied = await this.#folder.copy(from, to);
    this.#known.clear();
    if (copied) await this.#follow(from, to, "copy");
    return copied;
  }

  /** The `.git`s kept in the folder `from` go to `to` with it. One kept there, whose folder was
   * replaced or is long gone, is set aside: it is not the history of what is there now. */
  async #follow(from: string, to: string, how: "move" | "copy"): Promise<void> {
    if (await this.#kept.exists(to)) {
      const aside = `${REPLACED}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
      await this.#kept.mkdir(aside);
      await this.#kept.move(to, `${aside}/${to.split("/").pop()}`);
    }
    if (!(await this.#kept.exists(from))) return;
    await this.#kept.mkdir(parentOf(to));
    await this.#kept[how](from, to);
  }

  /** Copies between the two storages. */
  async #carry(from: string, to: string): Promise<boolean> {
    const stats = await this.stats(from);
    if (!stats) return false;
    if (stats.kind === "file") {
      await this.write(to, this.read(from));
      return true;
    }
    await this.mkdir(to);
    for await (const { name, path } of this.list(from)) await this.#carry(path, `${to}/${name}`);
    return true;
  }
}
