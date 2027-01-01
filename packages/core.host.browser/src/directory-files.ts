// A directory handle as a FilesApi whose listings ask for the files' sizes and dates many at a
// time: one after the other, which BrowserFilesApi does, takes 2 s for 5 000 files.

import { type FileInfo, type ListOptions, listInPathOrder } from "@statewalker/webrun-files";
import { BrowserFilesApi, type BrowserFilesApiOptions } from "@statewalker/webrun-files-browser";

/** How many files are asked at once. */
const AT_ONCE = 64;

export class DirectoryFiles extends BrowserFilesApi {
  readonly #root: FileSystemDirectoryHandle;

  constructor(options: BrowserFilesApiOptions) {
    super(options);
    this.#root = options.rootHandle;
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
