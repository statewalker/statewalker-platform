// A directory handle as a FilesApi whose listings ask for the files' sizes and dates many at a
// time: one after the other, which BrowserFilesApi does, takes 2 s for 5 000 files. The names come
// at once, the sizes one question per file, which a slow disk answers in its own time: the entries
// are given one by one as they are known, and with `namesFirst` nobody waits for the sizes. And this says why
// nothing is written where the browser forbids it: in a folder the person picked, Chrome lets no
// page write in a `.git` (from 156 in parts of it, 159 in all of it), and BrowserFilesApi drops that
// answer: its `mkdir` succeeds and makes nothing.

import { StorageError } from "@statewalker/core.sdk";
import type { NamesFirst } from "@statewalker/core.sdk/files";
import {
  type FileInfo,
  type ListOptions,
  listInPathOrder,
  normalizePath,
} from "@statewalker/webrun-files";
import { BrowserFilesApi, type BrowserFilesApiOptions } from "@statewalker/webrun-files-browser";

/** How many files are asked at once by all listings together; and while somebody asks for a file
 * itself, and so long after (ms): a slow disk answers in turn, and the person waits for the file. */
const AT_ONCE = 64;
const BESIDE = 4;
const QUIET = 300;
/** How long a listing with `namesFirst` waits for sizes (ms). */
const SIZES = 400;

const isGit = (name: string) => name.toLowerCase() === ".git";
const inGit = (path: string) => path.split("/").some(isGit);
const isForbidden = (e: unknown) => (e as { name?: unknown } | undefined)?.name === "SecurityError";
const NOT_DONE = new Error("not done");
const unlessNotDone = (e: unknown) => {
  if (e !== NOT_DONE) throw e;
};
const forbidden = () =>
  new StorageError(
    "protected",
    "The browser does not let a page write in a .git folder of your computer",
  );

export class DirectoryFiles extends BrowserFilesApi {
  readonly #root: FileSystemDirectoryHandle;
  /** The files asked for their size now, and what waits for its turn. */
  #asking = 0;
  #waiting: (() => void)[] = [];
  /** The calls for a file itself on their way, and when the last one ended. */
  #wanted = 0;
  #last = Number.NEGATIVE_INFINITY;
  /** The moves on their way, as `copy` is asked for them where a folder can't be moved at once. */
  readonly #moving = new Set<string>();

  constructor(options: BrowserFilesApiOptions) {
    super(options);
    this.#root = options.rootHandle;
  }

  override async mkdir(path: string): Promise<void> {
    await super.mkdir(path);
    if (inGit(path) && !(await this.exists(path))) await this.#refusal(path, undefined);
  }

  override async write(...args: Parameters<BrowserFilesApi["write"]>): Promise<void> {
    await super.write(...args).catch((e) => this.#refusal(args[0], e));
  }

  override createExclusive(
    ...args: Parameters<BrowserFilesApi["createExclusive"]>
  ): Promise<boolean> {
    return super.createExclusive(...args).catch((e) => this.#refusal(args[0], e));
  }

  override async move(source: string, target: string): Promise<boolean> {
    const moving = JSON.stringify([normalizePath(source), normalizePath(target)]);
    this.#moving.add(moving);
    try {
      return await this.#moved(source, target, super.move(source, target));
    } finally {
      this.#moving.delete(moving);
    }
  }

  override copy(source: string, target: string): Promise<boolean> {
    if (this.#moving.has(JSON.stringify([source, target]))) return this.#copyWhole(source, target);
    return this.#moved(source, target, super.copy(source, target));
  }

  /** The copy whose source is deleted next: all of it, or an error. BrowserFilesApi passes over what
   * it can't make, and a repository of the computer would lose its `.git`: that is asked first. What
   * was copied before an error stays: others may have written there. */
  async #copyWhole(source: string, target: string): Promise<boolean> {
    if ((await this.stats(source))?.kind !== "directory") return super.copy(source, target);
    const names = listInPathOrder(source, (dir) => this.#names(dir, new WeakMap()), {
      recursive: true,
    });
    for await (const { kind, path } of names)
      if (isGit(path.split("/").pop() ?? "")) {
        await this.#mayHold(target + path.slice(source.length), kind);
        break;
      }
    if (!(await super.copy(source, target))) return false;
    const sizes = async (at: string) => {
      const all = new Map<string, number>();
      for await (const entry of this.list(at, { recursive: true }))
        if (entry.kind === "file") all.set(entry.path.slice(at.length), entry.size);
      return all;
    };
    const [before, after] = [await sizes(source), await sizes(target)];
    for (const [path, size] of before)
      if (after.get(path) !== size)
        throw inGit(path) ? forbidden() : new Error(`Not copied whole: ${source}${path}`);
    return true;
  }

  /** Makes `git`, a `.git` (a file in a worktree); where the browser forbids it, throws so, and the folders made
   * on the way go again, unless something is in them by now. */
  async #mayHold(git: string, kind: FileInfo["kind"]): Promise<void> {
    const made: [FileSystemDirectoryHandle, string][] = [];
    let folder = this.#root;
    try {
      const names = git.split("/").filter(Boolean);
      const last = kind === "file" ? names.pop() : undefined;
      for (const name of names) {
        const there = await folder.getDirectoryHandle(name).catch(() => undefined);
        if (!there) made.unshift([folder, name]);
        folder = there ?? (await folder.getDirectoryHandle(name, { create: true }));
      }
      if (last) await folder.getFileHandle(last, { create: true });
    } catch (e) {
      // (not recursive: the browser removes an empty folder only)
      for (const [parent, name] of made) await parent.removeEntry(name).catch(() => {});
      throw isForbidden(e) ? forbidden() : e;
    }
  }

  /** What a move or a copy into `path` answers; "not done" says nothing of a browser's refusal. */
  async #moved(source: string, path: string, done: Promise<boolean>): Promise<boolean> {
    const made = await done.catch((e) => this.#refusal(inGit(path) ? path : source, e));
    if (!made && inGit(path) && (await this.exists(source)))
      await this.#refusal(path, NOT_DONE).catch(unlessNotDone);
    return made;
  }

  /** Throws why nothing could be written at `path`: the browser forbids its `.git` (told by asking
   * for that folder, which the write would have made), else `error`, if there is one. */
  async #refusal(path: string, error: unknown): Promise<never> {
    if (inGit(path)) {
      if (isForbidden(error)) throw forbidden();
      const names = path.split("/").filter(Boolean);
      let folder = this.#root;
      try {
        for (const name of names.slice(0, names.findIndex(isGit) + 1))
          folder = await folder.getDirectoryHandle(name, { create: true });
      } catch (e) {
        if (isForbidden(e)) throw forbidden();
      }
    }
    throw error ?? new Error(`Cannot create directory: ${path}`);
  }

  /** With `namesFirst`, the files whose size does not come soon have none (nor a date). */
  override async *list(path: string, options?: ListOptions & NamesFirst): AsyncIterable<FileInfo> {
    const at = `/${path.split("/").filter(Boolean).join("/")}`;
    const handles = new WeakMap<FileInfo, FileSystemFileHandle>();
    const names = listInPathOrder(at, (dir) => this.#names(dir, handles), options);
    let late = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const patience =
      options?.namesFirst &&
      new Promise<"late">((done) => {
        timer = setTimeout(() => {
          late = true;
          done("late");
        }, SIZES);
      });
    const sized = async (entry: FileInfo): Promise<FileInfo | undefined> => {
      const handle = handles.get(entry);
      if (!handle || late) return entry;
      // one removed meanwhile, or no longer granted, is not listed
      const file = await this.#fileOf(handle, () => late);
      if (!file) return late ? entry : undefined;
      return { ...entry, size: file.size, lastModified: file.lastModified } as FileInfo;
    };
    const ahead: { entry: FileInfo; sized: Promise<FileInfo | undefined> }[] = [];
    try {
      for (let ended = false; ; ) {
        while (!ended && ahead.length < AT_ONCE) {
          const { done, value } = await names.next();
          if (done) ended = true;
          else ahead.push({ entry: value, sized: sized(value) });
        }
        const next = ahead.shift();
        if (!next) return;
        const known = await (patience ? Promise.race([next.sized, patience]) : next.sized);
        if (known) yield known === "late" ? next.entry : known;
      }
    } finally {
      clearTimeout(timer);
      await names.return(undefined);
    }
  }

  override async *read(...args: Parameters<BrowserFilesApi["read"]>): AsyncIterable<Uint8Array> {
    this.#wanted++;
    try {
      yield* super.read(...args);
    } finally {
      this.#done();
    }
  }

  override stats(path: string): ReturnType<BrowserFilesApi["stats"]> {
    this.#wanted++;
    return super.stats(path).finally(() => this.#done());
  }

  #done() {
    this.#wanted--;
    this.#last = performance.now();
  }

  #room() {
    const wanted = this.#wanted || performance.now() - this.#last < QUIET;
    return (wanted ? BESIDE : AT_ONCE) - this.#asking;
  }

  /** The file of `handle`, in its turn; undefined when it is gone, or nobody waits for it any more (`late`). */
  async #fileOf(handle: FileSystemFileHandle, late: () => boolean): Promise<File | undefined> {
    while (this.#room() <= 0) await new Promise<void>((turn) => this.#waiting.push(turn));
    if (late()) {
      this.#waiting.shift()?.();
      return undefined;
    }
    this.#asking++;
    try {
      return await handle.getFile().catch(() => undefined);
    } finally {
      this.#asking--;
      for (const turn of this.#waiting.splice(0, Math.max(0, this.#room()))) turn();
    }
  }

  /** What is in `dir`, in no order, the files without their size; nothing where there is no such
   * directory. */
  async #names(dir: string, handles: WeakMap<FileInfo, FileSystemFileHandle>) {
    let folder = this.#root;
    try {
      for (const name of dir.split("/").filter(Boolean))
        folder = await folder.getDirectoryHandle(name);
    } catch {
      return [];
    }
    const out: FileInfo[] = [];
    for await (const [name, handle] of folder.entries()) {
      const entry = {
        kind: handle.kind,
        name,
        path: `${dir === "/" ? "" : dir}/${name}`,
      } as FileInfo;
      if (handle.kind === "file") handles.set(entry, handle as FileSystemFileHandle);
      out.push(entry);
    }
    return out;
  }
}
