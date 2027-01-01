// What the folders hold, as their storages listed it last. The explorers' trees, their breadcrumbs
// and the panels read the same folders after every change and every click, and a storage may be far
// away (a browser's folder, a bucket): a folder is listed again once something in it changed, not
// when anything in the workspace did.

import type { Mount, Workspace } from "@statewalker/core.sdk";
import { type FilesSpec, ProjectFiles } from "@statewalker/system.files/api";
import type { FileInfo } from "@statewalker/webrun-files";
import { type Located, within } from "./paths.js";

/** The folders kept, and the entries of them all, at most (the ones listed first go first). */
const MAX_FOLDERS = 500;
const MAX_ENTRIES = 200_000;

interface Kept {
  mount: Mount;
  entries: Promise<FileInfo[]>;
  count: number;
}

const specOf = (mount: Mount): FilesSpec => mount.require(ProjectFiles).spec;

/** Whether a change in `changed` may show in `mount`: one that shows other folders, or whose storage
 * may hold the other's files too (two mounts of one directory, or of one inside the other). */
function shares(mount: Mount, changed: Mount): boolean {
  if (mount.shows) return true;
  const [a, b] = [specOf(mount), specOf(changed)];
  if (a.backend !== b.backend) return false;
  if ((a.handle ?? "") !== (b.handle ?? "")) return false;
  const [x, y] = [String(a.root ?? ""), String(b.root ?? "")];
  return x.startsWith(y) || y.startsWith(x);
}

export class Listings {
  #workspace: Workspace;
  #kept = new Map<string, Kept>();

  constructor(workspace: Workspace) {
    this.#workspace = workspace;
  }

  /** What the storage of the folder `at` lists in it. A failure isn't kept. */
  of({ uri, files, path, resource: { mount } }: Located): Promise<FileInfo[]> {
    const before = this.#kept.get(uri);
    // another mount at the same place is another storage
    if (before && before.mount === mount) return before.entries;
    const kept: Kept = {
      mount,
      count: 0,
      entries: (async () => {
        const entries: FileInfo[] = [];
        for await (const entry of files.list(path)) entries.push(entry);
        return entries;
      })(),
    };
    this.#kept.set(uri, kept);
    kept.entries.then(
      ({ length }) => {
        kept.count = length;
        this.#trim();
      },
      () => this.#kept.get(uri) === kept && this.#kept.delete(uri),
    );
    return kept.entries;
  }

  #trim() {
    let entries = 0;
    for (const { count } of this.#kept.values()) entries += count;
    for (const [uri, { count }] of this.#kept) {
      if (this.#kept.size <= MAX_FOLDERS && entries <= MAX_ENTRIES) return;
      this.#kept.delete(uri);
      entries -= count;
    }
  }

  /** `uri` changed: the folders above it and those inside it are listed again. */
  changed(uri: string): void {
    let mount: Mount | undefined;
    try {
      mount = this.#workspace.resource(uri).mount;
    } catch {
      // in no mount (any more)
    }
    if (!mount) {
      this.clear();
      return;
    }
    for (const [folder, kept] of this.#kept)
      if (
        within(uri, folder) ||
        within(folder, uri) ||
        (kept.mount !== mount && shares(kept.mount, mount))
      )
        this.#kept.delete(folder);
  }

  clear(): void {
    this.#kept.clear();
  }
}
