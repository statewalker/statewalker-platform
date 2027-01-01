// A directory handle as a FilesApi whose listings ask for the files' sizes and dates many at a
// time: one after the other, which BrowserFilesApi does, takes 2 s for 5 000 files. And that says
// why nothing is written where the browser forbids it: in a folder the person picked, Chrome lets no
// page write in a `.git` (from 156 in parts of it, 159 in all of it), and BrowserFilesApi drops that
// answer: its `mkdir` succeeds and makes nothing.

import { StorageError } from "@statewalker/core.sdk";
import { type FileInfo, type ListOptions, listInPathOrder } from "@statewalker/webrun-files";
import { BrowserFilesApi, type BrowserFilesApiOptions } from "@statewalker/webrun-files-browser";

/** How many files are asked at once. */
const AT_ONCE = 64;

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

  override move(source: string, target: string): Promise<boolean> {
    return this.#moved(source, target, super.move(source, target));
  }

  override copy(source: string, target: string): Promise<boolean> {
    return this.#moved(source, target, super.copy(source, target));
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

  override async *list(path: string, options?: ListOptions): AsyncIterable<FileInfo> {
    const at = `/${path.split("/").filter(Boolean).join("/")}`;
    yield* listInPathOrder(at, (dir) => this.#entries(dir), options);
  }

  /** What is in `dir`, in no order; nothing where there is no such directory. */
  async #entries(dir: string): Promise<FileInfo[]> {
    let folder = this.#root;
    try {
      for (const name of dir.split("/").filter(Boolean))
        folder = await folder.getDirectoryHandle(name);
    } catch {
      return [];
    }
    const out: FileInfo[] = [];
    const files: FileSystemFileHandle[] = [];
    const pathOf = (name: string) => `${dir === "/" ? "" : dir}/${name}`;
    for await (const [name, handle] of folder.entries())
      if (handle.kind === "directory") out.push({ kind: "directory", name, path: pathOf(name) });
      else files.push(handle as FileSystemFileHandle);
    let next = 0;
    const ask = async () => {
      for (let handle = files[next++]; handle; handle = files[next++]) {
        const { name } = handle;
        // one removed meanwhile, or no longer granted, is not listed
        const file = await handle.getFile().catch(() => undefined);
        if (!file) continue;
        const { size, lastModified } = file;
        out.push({ kind: "file", name, path: pathOf(name), size, lastModified });
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, ask));
    return out;
  }
}
