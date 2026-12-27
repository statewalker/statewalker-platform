// The outputs a build is writing right now, kept in its builder's instance before they are written:
// a host that stops between an output and the record of what the build wrote (builds.ts) leaves a
// file that the resumed build knows for its own.

import type { FilesApi } from "@statewalker/webrun-files";
import { readText, writeBytes } from "./builder.js";

export class Writing {
  #storage: FilesApi;
  #file: string;
  #output: string;
  /** Being written now. */
  #now = new Set<string>();
  /** Named in the file: those, and the ones written that the main record does not name yet. */
  #named = new Set<string>();
  /** One write of the file at a time. */
  #last: Promise<unknown> = Promise.resolve();

  /** `file` in `storage`, about the output folder `output`. */
  constructor(storage: FilesApi, file: string, output: string) {
    this.#storage = storage;
    this.#file = file;
    this.#output = output;
  }

  /** The paths being written when the host stopped, and whose file is there. The others are
   * forgotten: a file that comes there later is someone else's. */
  async left(outputs: FilesApi): Promise<string[]> {
    const raw = await readText(this.#storage, this.#file);
    const { output, paths = [] } = raw
      ? (JSON.parse(raw) as { output?: string; paths?: string[] })
      : {};
    if (raw && output !== this.#output) await this.#storage.remove(this.#file);
    if (output !== this.#output) return [];
    const there = await Promise.all(paths.map((p) => outputs.exists(`/${p}`)));
    const left = paths.filter((_, i) => there[i]);
    this.#named = new Set(left);
    if (left.length < paths.length) await this.#keep();
    return left;
  }

  /** Runs `write`, which makes `path`, where no file is yet. */
  async during<T>(path: string, write: () => Promise<T>): Promise<T> {
    this.#now.add(path);
    try {
      await this.#serial(() => {
        this.#named.add(path);
        return this.#keep();
      });
      return await write();
    } finally {
      this.#now.delete(path);
    }
  }

  /** Writes the main record of what was written; what it names needs no name here. */
  saved(record: () => Promise<void>): Promise<void> {
    return this.#serial(async () => {
      const still = new Set(this.#now);
      await record();
      if (!this.#named.size) return;
      this.#named = still;
      await this.#keep();
    });
  }

  #keep(): Promise<unknown> {
    const kept = { output: this.#output, paths: [...this.#named] };
    return this.#named.size
      ? writeBytes(this.#storage, this.#file, JSON.stringify(kept))
      : this.#storage.remove(this.#file);
  }

  #serial<T>(work: () => Promise<T>): Promise<T> {
    const next = this.#last.then(work);
    this.#last = next.catch(() => {});
    return next;
  }
}
