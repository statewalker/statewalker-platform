// A directory handle as a FilesApi whose listings ask for the files' sizes and dates many at a
// time: one after the other, which BrowserFilesApi does, takes 2 s for 5 000 files. The names come
// at once, the sizes one question per file, which a slow disk answers in its own time: the entries
// are given one by one as they are known, and with `namesFirst` nobody waits for the sizes.

import type { NamesFirst } from "@statewalker/core.sdk/files";
import { type FileInfo, type ListOptions, listInPathOrder } from "@statewalker/webrun-files";
import { BrowserFilesApi, type BrowserFilesApiOptions } from "@statewalker/webrun-files-browser";

/** How many files are asked at once by all listings together; and while somebody asks for a file
 * itself, and so long after (ms): a slow disk answers in turn, and the person waits for the file. */
const AT_ONCE = 64;
const BESIDE = 4;
const QUIET = 300;
/** How long a listing with `namesFirst` waits for sizes (ms). */
const SIZES = 400;

export class DirectoryFiles extends BrowserFilesApi {
  readonly #root: FileSystemDirectoryHandle;
  /** The files asked for their size now, and what waits for its turn. */
  #asking = 0;
  #waiting: (() => void)[] = [];
  /** The calls for a file itself on their way, and when the last one ended. */
  #wanted = 0;
  #last = Number.NEGATIVE_INFINITY;

  constructor(options: BrowserFilesApiOptions) {
    super(options);
    this.#root = options.rootHandle;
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
