// The mounts other fragments contribute (the `mount-types` point, mount-types.ts), kept in step:
// each extension's reference resolved once into a mount source, its mounts read again after each
// change, checked (the id's pattern, no clash with a built-in mount or an earlier one), and the
// whole told to the files fragment, which rebuilds its composite FilesApi from them. Free of the
// client API, so Node tests drive it with plain extensions.

import {
  MOUNT_ID_PATTERN,
  type MountDescriptor,
  type MountSource,
  type MountTypeData,
} from "@statewalker/files.core";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { MemFilesApi } from "@statewalker/webrun-files-mem";

/** A `mount-types` extension as the registry needs it (the client API's `ClientExtension`). */
export interface MountTypeExtension {
  readonly id: string;
  readonly contributor: string;
  readonly data: unknown;
  call<T = unknown>(...args: unknown[]): Promise<T>;
}

/** A contributed mount: what its source said, its mount type and the fragment behind it. */
export interface ContributedMount extends MountDescriptor {
  /** The `mount-types` entry's id. */
  readonly type: string;
  readonly contributor: string;
}

interface Entry {
  readonly extension: MountTypeExtension;
  source?: MountSource;
  off?: () => void;
  /** The source's mounts as last read (unchecked). */
  mounts: readonly MountDescriptor[];
  /** Bumped by each read, so a slow read never overwrites a newer one. */
  generation: number;
  gone: boolean;
}

export interface MountRegistryOptions {
  /** Ids of the built-in mounts, which no contributed mount may take. */
  readonly reserved: readonly string[];
  /** Where refusals and failures go (console.warn by default). */
  readonly warn?: (message: string) => void;
}

export class MountRegistry {
  readonly #reserved: ReadonlySet<string>;
  readonly #warn: (message: string) => void;
  readonly #entries = new Map<string, Entry>();
  readonly #listeners = new Set<() => void>();
  readonly #pending = new Set<Promise<void>>();
  readonly #warned = new Set<string>();
  #mounts: readonly ContributedMount[] = [];

  constructor(options: MountRegistryOptions) {
    this.#reserved = new Set(options.reserved);
    this.#warn = options.warn ?? ((message) => console.warn(`[files] ${message}`));
  }

  /** The contributed mounts now, checked, in the extensions' order. */
  mounts(): readonly ContributedMount[] {
    return this.#mounts;
  }

  /** Follow the mounts. Returns a disposer. */
  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Settles once every source resolution and read started so far is done. */
  async settled(): Promise<void> {
    while (this.#pending.size > 0) await Promise.allSettled([...this.#pending]);
  }

  /** The point's extensions now: new ones are resolved, gone ones dropped with their mounts. */
  update(extensions: readonly MountTypeExtension[]): void {
    const live = new Set(extensions.map((e) => e.id));
    let dropped = false;
    for (const [id, entry] of this.#entries) {
      if (live.has(id)) continue;
      this.#entries.delete(id);
      this.#release(entry);
      dropped = true;
    }
    // Keep the extensions' order (a Map keeps insertion order: rebuild it).
    const previous = new Map(this.#entries);
    this.#entries.clear();
    for (const extension of extensions) {
      const known = previous.get(extension.id);
      if (known) {
        this.#entries.set(extension.id, known);
        continue;
      }
      const entry: Entry = { extension, mounts: [], generation: 0, gone: false };
      this.#entries.set(extension.id, entry);
      this.#track(this.#start(entry));
    }
    if (dropped) this.#publish();
  }

  /** Release every source (the files fragment stops). */
  dispose(): void {
    for (const entry of this.#entries.values()) this.#release(entry);
    this.#entries.clear();
    this.#publish();
  }

  #track(work: Promise<void>): void {
    this.#pending.add(work);
    void work.finally(() => this.#pending.delete(work));
  }

  #release(entry: Entry): void {
    entry.gone = true;
    entry.off?.();
    try {
      entry.source?.dispose?.();
    } catch (error) {
      this.#warn(`mount type ${entry.extension.id}: dispose failed: ${message(error)}`);
    }
  }

  async #start(entry: Entry): Promise<void> {
    const { extension } = entry;
    try {
      const source = await extension.call<MountSource>({ fragment: extension.contributor });
      if (!source || typeof source.mounts !== "function" || typeof source.onChange !== "function")
        throw new TypeError("its reference gave no mount source");
      if (entry.gone) {
        source.dispose?.();
        return;
      }
      entry.source = source;
      entry.off = source.onChange(() => {
        if (!entry.gone) this.#track(this.#read(entry));
      });
      await this.#read(entry);
    } catch (error) {
      this.#warn(`mount type ${extension.id} of ${extension.contributor}: ${message(error)}`);
    }
  }

  async #read(entry: Entry): Promise<void> {
    const generation = ++entry.generation;
    const source = entry.source;
    if (!source) return;
    try {
      const mounts = await source.mounts();
      if (entry.gone || generation !== entry.generation) return;
      entry.mounts = Array.isArray(mounts) ? mounts : [];
    } catch (error) {
      if (entry.gone || generation !== entry.generation) return;
      this.#warn(
        `mount type ${entry.extension.id}: its mounts could not be read: ${message(error)}`,
      );
      entry.mounts = [];
    }
    this.#publish();
  }

  /** Check every source's mounts in order, then tell the listeners. */
  #publish(): void {
    const taken = new Set(this.#reserved);
    const result: ContributedMount[] = [];
    for (const entry of this.#entries.values()) {
      const type = (entry.extension.data as Partial<MountTypeData> | undefined)?.id;
      for (const mount of entry.mounts) {
        const id = String(mount?.id);
        if (!MOUNT_ID_PATTERN.test(id)) {
          this.#once(`bad:${entry.extension.id}:${id}`, `mount "${id}" refused: not a mount id`);
          continue;
        }
        if (taken.has(id)) {
          this.#once(
            `clash:${entry.extension.id}:${id}`,
            `mount "${id}" of ${entry.extension.contributor} refused: another mount has that id`,
          );
          continue;
        }
        taken.add(id);
        const files = mount.status === "ready" ? mount.files : undefined;
        result.push({
          id,
          title: typeof mount.title === "string" && mount.title ? mount.title : id,
          ...(mount.icon ? { icon: mount.icon } : {}),
          status: files ? "ready" : "unavailable",
          ...(files ? { files } : {}),
          ...(!files && mount.reason ? { reason: mount.reason } : {}),
          ...(mount.backend ? { backend: mount.backend } : {}),
          type: type ?? entry.extension.id,
          contributor: entry.extension.contributor,
        });
      }
    }
    this.#mounts = result;
    for (const listener of [...this.#listeners]) {
      try {
        listener();
      } catch (error) {
        this.#warn(`a mounts listener failed: ${message(error)}`);
      }
    }
  }

  #once(key: string, text: string): void {
    if (this.#warned.has(key)) return;
    this.#warned.add(key);
    this.#warn(text);
  }
}

/**
 * One FilesApi over mounts, `/<id>/<path>`: a new composite each time the mounts change (the
 * composite cannot unmount). Across two mounts it copies (and moves, copy then remove) by
 * streaming the source's chunks into the target, file by file.
 */
export function composeFiles(mounts: readonly { id: string; files: FilesApi }[]): FilesApi {
  const composite = new CompositeFilesApi(new MemFilesApi());
  for (const mount of mounts) composite.mount(`/${mount.id}`, mount.files);
  return composite;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
