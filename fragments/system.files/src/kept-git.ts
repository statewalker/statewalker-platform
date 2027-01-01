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
  readFile,
  readText,
  removeMovedSource,
} from "@statewalker/webrun-files";

const GIT = ".git";
/** Where a kept `.git` goes whose folder was replaced by another one: never lost by a rename. */
const REPLACED = "/.replaced-git";

/** Where a folder's move is noted until its end is known. */
const MOVING = "/.moving-git";
/** How long a folder that still stands at its old place may yet move (ms). */
const GIVEN_UP = 60 * 60_000;

/** How often that is looked at while files are read (ms). */
const LOOK_EVERY = 1000;

/** A folder on its way; `replaces`: something was at its new place. */
interface Moving {
  from: string;
  to: string;
  replaces: boolean;
}

type Bytes = Iterable<Uint8Array> | AsyncIterable<Uint8Array>;
/** The storages this is laid over: clients of a FilesRpc, which append. */
type Appending = FilesApi & { append(path: string, content: Bytes): Promise<void> };

/** The storages that are a folder picked in a browser: served by the page, or opened by a runtime in
 * the browser itself. */
export const isPicked = (spec: { backend: string; handle?: string }) =>
  (spec.backend === "page-local" || spec.backend === "local") && !!spec.handle;

/** (no mount is named so) */
const ROOT = "git:";
/** The storage of the `.git`s kept for the picked folder `handle`, whatever mounts show it. */
export const keptGitOf = (spec: { handle?: string }) => ({
  backend: "sqlite",
  root: `${ROOT}${spec.handle}`,
});

/** The picked folder whose `.git`s the storage `spec` keeps. */
export const pickedOf = (spec: { backend: string; root?: string }) =>
  spec.backend === "sqlite" && spec.root?.startsWith(ROOT)
    ? spec.root.slice(ROOT.length)
    : undefined;

/** A `.git` kept for another picked folder, which may be of a folder just picked: a browser that
 * forgot a folder (its data erased, another browser, another computer) gives it a new handle. */
export interface KeptElsewhere {
  handle: string;
  /** How that folder was mounted last, when it is known. */
  title?: string;
  /** When its history changed last (ms). */
  used: number;
  path: string;
  /** Some of the files its index names, as paths of the picked folder. */
  files: string[];
}

/** How many of its files a history is known again by. */
const SAMPLE = 40;
/** Where a history stands until the whole of it is there. */
const ARRIVING = "/.arriving-git";

/** The `.git`s kept in `kept`: not those set aside, or arriving. */
async function* gitsIn(kept: FilesApi, folder = "/"): AsyncIterable<string> {
  for await (const { kind, name, path } of kept.list(folder)) {
    if (kind !== "directory" || [REPLACED, ARRIVING, MOVING].includes(path)) continue;
    if (name === GIT) yield path;
    else yield* gitsIn(kept, path);
  }
}

/** An index entry's mode for a repository in the repository. */
const GITLINK = 0o160000;

/** The files a git index names (versions 2 and 3), some of them from all over it. */
export function indexed(index: Uint8Array, most = SAMPLE): string[] {
  const view = new DataView(index.buffer, index.byteOffset, index.byteLength);
  const text = new TextDecoder();
  if (index.length < 12 || text.decode(index.subarray(0, 4)) !== "DIRC") return [];
  if (view.getUint32(4) > 3) return [];
  const count = view.getUint32(8);
  const step = Math.max(1, Math.ceil(count / most));
  const out: string[] = [];
  let at = 12;
  for (let n = 0; n < count && at + 62 <= index.length; n++) {
    const name = at + (view.getUint16(at + 60) & 0x4000 ? 64 : 62);
    const end = index.indexOf(0, name);
    if (end < 0) break;
    // (another repository's folder says little: it is no file)
    if (n % step === 0 && view.getUint32(at + 24) !== GITLINK)
      out.push(text.decode(index.subarray(name, end)));
    at += (end - at + 8) & ~7;
  }
  return out;
}

/** What `kept`, the storage of the folder `handle`, has of histories with files, the last used
 * first. */
export async function historiesOf(kept: FilesApi, handle: string) {
  const out: KeptElsewhere[] = [];
  for await (const path of gitsIn(kept)) {
    const index = `${path}/index`;
    const stats = await kept.stats(index);
    if (stats?.kind !== "file") continue;
    const at = parentOf(path) === "/" ? "" : parentOf(path);
    const files = indexed(await readFile(kept, index)).map((file) => `${at}/${file}`);
    if (files.length) out.push({ handle, path, files, used: stats.lastModified });
  }
  return out;
}

/** Whether a `.git` is kept at `path`: an empty file there is a place taken for a copy that never
 * came. */
async function keptAt(kept: FilesApi, path: string): Promise<boolean> {
  const stats = await kept.stats(path);
  return stats?.kind === "directory" || !!stats?.size;
}

/** Copies the `.git` at `path` from one kept storage to another that has none there: all of it, or
 * nothing. One made there meanwhile stays, and nothing is copied: its place is taken with one
 * statement of the database, which fails where anything is. */
export async function adoptGit(from: FilesApi, to: FilesApi, path: string): Promise<boolean> {
  if (await keptAt(to, path)) return false;
  await to.remove(path);
  const arriving = `${ARRIVING}/${crypto.randomUUID()}`;
  try {
    await to.mkdir(arriving);
    for await (const entry of from.list(path, { recursive: true })) {
      const at = arriving + entry.path.slice(path.length);
      if (entry.kind === "directory") await to.mkdir(at);
      else await to.write(at, from.read(entry.path));
    }
    await to.mkdir(parentOf(path));
    if (!(await to.createExclusive?.(path, []))) return false;
    try {
      return await to.move(arriving, path);
    } finally {
      if (!(await keptAt(to, path))) await to.remove(path);
    }
  } finally {
    await to.remove(arriving);
  }
}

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
  #notes: Promise<Map<string, Moving>> | undefined;
  #settling: Promise<void> | undefined;
  /** When the moves not ended were last looked at (ms). */
  #looked = 0;
  /** The notes of the moves being made here. */
  readonly #live = new Set<string>();

  constructor(folder: Appending, kept: Appending) {
    this.#folder = folder;
    this.#kept = kept;
  }

  async #isKept(git: string): Promise<boolean> {
    if (this.#known.has(git)) return true;
    const kept = await keptAt(this.#kept, git);
    if (kept) this.#known.add(git);
    return kept;
  }

  /** The storage that holds `path`; undefined when it is in a `.git` that neither has. */
  async #holding(path: string): Promise<Appending | undefined> {
    const git = gitAt(path);
    if (!git) return this.#folder;
    await this.#settled();
    if (await this.#isKept(git)) return this.#kept;
    return (await this.#folder.exists(git)) ? this.#folder : undefined;
  }

  /** The storage to write `path` in: a new `.git` is kept, its folder made as any write makes it. */
  async #writing(path: string): Promise<Appending> {
    await this.#settled();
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
    yield* this.listedIn(path, this.#folder.list(normalizePath(path), options), options);
  }

  /** What is listed at `path`, where the folder itself lists `own` there. */
  async *listedIn(
    path: string,
    own: AsyncIterable<FileInfo>,
    options?: ListOptions,
  ): AsyncIterable<FileInfo> {
    const at = normalizePath(path);
    if (gitAt(at)) {
      const holding = await this.#holding(at);
      if (holding) yield* holding.list(at, options);
      return;
    }
    await this.#settled();
    yield* mergeInPathOrder([this.#keptIn(at, options), this.#ownIn(own)]);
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

  /** What is listed (`own`) of the folder itself, without a `.git` that a kept one stands for. */
  async *#ownIn(own: AsyncIterable<FileInfo>): AsyncIterable<FileInfo> {
    const hidden = new Map<string, Promise<boolean>>();
    for await (const entry of own) {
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
    await this.#settled(true);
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
    await this.#settled(true);
    if (gitAt(from) || gitAt(to)) {
      const [held, into] = [await this.#holding(from), await this.#writing(to)];
      if (!held) return false;
      this.#known.clear();
      if (held === into) return held.move(from, to);
      if (!(await this.#carry(from, to))) return false;
      await removeMovedSource(this, from, to);
      return true;
    }
    const replaces = await this.#folder.exists(to);
    const carries = await this.#kept.exists(from);
    // noted first: the folder may still move after its page's answer is given up
    const note = carries ? await this.#note({ from, to, replaces }) : "";
    try {
      const moved = await this.#folder.move(from, to);
      // (a history gone from here meanwhile followed already: another mount of the folder saw to it)
      if (moved && (!carries || (await this.#kept.exists(from))))
        await this.#follow({ from, to, replaces });
      if (note) await this.#forget(note);
      return moved;
    } finally {
      this.#live.delete(note);
      this.#known.clear();
    }
  }

  async copy(source: string, target: string): Promise<boolean> {
    const [from, to] = [normalizePath(source), normalizePath(target)];
    await this.#settled(true);
    if (gitAt(from) || gitAt(to)) {
      const [held, into] = [await this.#holding(from), await this.#writing(to)];
      if (!held) return false;
      return held === into ? held.copy(from, to) : this.#carry(from, to);
    }
    if (!(await this.#folder.exists(to))) await this.#setAside(to);
    const copied = await this.#folder.copy(from, to);
    this.#known.clear();
    if (copied && (await this.#kept.exists(from))) {
      await this.#kept.mkdir(parentOf(to));
      await this.#kept.copy(from, to);
    }
    return copied;
  }

  /** The `.git`s kept in the folder that moved go with it. What is kept at its new place is of a
   * folder long gone, or of the one it replaced: not the history of what is there now. */
  async #follow({ from, to, replaces }: Moving): Promise<void> {
    const carries = await this.#kept.exists(from);
    if (carries || !replaces) await this.#setAside(to);
    if (!carries) return;
    await this.#kept.mkdir(parentOf(to));
    await this.#kept.move(from, to);
  }

  /** What is kept at `path` is out of the way, and not lost. */
  async #setAside(path: string): Promise<void> {
    if (!(await this.#kept.exists(path))) return;
    const aside = `${REPLACED}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    await this.#kept.mkdir(aside);
    await this.#kept.move(path, `${aside}/${path.split("/").pop()}`);
    this.#known.clear();
  }

  // ---- moves whose end is not known ------------------------------------------------------------

  async #note(moving: Moving): Promise<string> {
    const note = `${MOVING}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    this.#live.add(note);
    await this.#kept.write(note, [new TextEncoder().encode(JSON.stringify(moving))]);
    (await this.#noted()).set(note, moving);
    return note;
  }

  async #forget(note: string): Promise<void> {
    (await this.#noted()).delete(note);
    await this.#kept.remove(note);
  }

  /** The moves noted and not ended, also those of a runtime that stopped meanwhile. */
  #noted(): Promise<Map<string, Moving>> {
    if (this.#notes) return this.#notes;
    const read = async () => {
      const notes = new Map<string, Moving>();
      if (!(await this.#kept.exists(MOVING))) return notes;
      for await (const { path } of this.#kept.list(MOVING))
        notes.set(path, JSON.parse(await readText(this.#kept, path)) as Moving);
      return notes;
    };
    const notes = read();
    this.#notes = notes;
    notes.catch(() => {
      this.#notes = undefined;
    });
    return notes;
  }

  /** Has the histories follow the folders that moved after all, before anything else is done. */
  async #settled(now = false): Promise<void> {
    const notes = await this.#noted();
    if ([...notes.keys()].every((note) => this.#live.has(note))) return;
    if (!now && !this.#settling && Date.now() - this.#looked < LOOK_EVERY) return;
    this.#settling ??= this.#settle(notes).finally(() => {
      this.#settling = undefined;
    });
    await this.#settling;
  }

  async #settle(notes: Map<string, Moving>): Promise<void> {
    this.#looked = Date.now();
    for (const [note, moving] of [...notes]) {
      if (this.#live.has(note)) continue;
      const [before, after] = [
        await this.#folder.exists(moving.from),
        await this.#folder.exists(moving.to),
      ];
      // both there: still being copied, or it stopped half way; neither: gone since
      if (!before && after && (await this.#kept.exists(moving.from))) await this.#follow(moving);
      const asked = Number(note.slice(MOVING.length + 1).split("-")[0]);
      if (!before || Date.now() - asked > GIVEN_UP) await this.#forget(note);
      this.#known.clear();
    }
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
