// What the folders hold, as their storages listed it last. The explorers' trees, their breadcrumbs
// and the panels read the same folders after every change and every click, and a storage may be far
// away (a browser's folder, a bucket): a folder is listed again once something in it changed, not
// when anything in the workspace did.

import type { Mount, Workspace } from "@statewalker/core.sdk";
import { type FilesSpec, ProjectFiles } from "@statewalker/system.files/api";
import type { FileInfo } from "@statewalker/webrun-files";
import { type Located, within } from "./paths.js";

/** The folders kept, and the entries of them all, at most (the ones listed first go first), but for
 * those asked for in the last `USED` ms: an open folder left out would be listed again at once. */
const MAX_FOLDERS = 500;
const MAX_ENTRIES = 200_000;
const USED = 600_000;

/** How long a view waits for a folder (ms): one that takes longer shows what it held before, or that
 * it loads, and is told when it is there. Nobody's click waits for a storage. */
const PATIENCE = 250;
/** How long a failure that came late is told instead of asking again (ms). */
const FAILURE_KEPT = 5000;

interface Kept {
  mount: Mount;
  /** What it held when it was last listed; `current` until something in it changes. */
  entries?: FileInfo[];
  current: boolean;
  /** When somebody asked for it last. */
  used: number;
  /** The listing on its way, and its number. */
  asked?: Promise<FileInfo[]>;
  n: number;
  /** The number of the listing `entries` are of. */
  of: number;
  /** Somebody went on without the listing on its way. */
  awaited?: boolean;
  failed?: { error: unknown; at: number };
}

/** A folder's entries; `loading` when its storage has not answered and it was not listed before. */
export interface Stored {
  entries: FileInfo[];
  loading?: boolean;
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
  /** Told when a folder somebody went on without is there. */
  #arrived: () => void;
  #kept = new Map<string, Kept>();

  constructor(workspace: Workspace, arrived: () => void) {
    this.#workspace = workspace;
    this.#arrived = arrived;
  }

  /** What the storage of the folder `at` lists in it; with `whole`, however long that takes. */
  async of(at: Located, whole = false): Promise<Stored> {
    const { mount } = at.resource;
    let kept = this.#kept.get(at.uri);
    // another mount at the same place is another storage
    if (!kept || kept.mount !== mount) {
      kept = { mount, current: false, used: 0, n: 0, of: 0 };
      this.#kept.set(at.uri, kept);
    }
    kept.used = Date.now();
    if (kept.current && kept.entries) return { entries: kept.entries };
    const { failed } = kept;
    if (failed && Date.now() - failed.at < FAILURE_KEPT) throw failed.error;
    const asked = kept.asked ?? this.#ask(at, kept);
    if (whole) return { entries: await asked };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<undefined>((done) => {
      timer = setTimeout(() => done(undefined), PATIENCE);
    });
    const entries = await Promise.race([asked, late]).finally(() => clearTimeout(timer));
    if (entries) return { entries };
    kept.awaited = true;
    return kept.entries ? { entries: kept.entries } : { entries: [], loading: true };
  }

  #ask({ files, path }: Located, kept: Kept): Promise<FileInfo[]> {
    const n = ++kept.n;
    const asked = (async () => {
      const entries: FileInfo[] = [];
      for await (const entry of files.list(path)) entries.push(entry);
      return entries;
    })();
    kept.asked = asked;
    kept.failed = undefined;
    const settle = (answer: { entries: FileInfo[] } | { error: unknown }) => {
      // the last one asked; an older one (something changed meanwhile) is better than none
      const last = kept.asked === asked;
      if (last) kept.asked = undefined;
      const { awaited } = kept;
      if ("entries" in answer) {
        if (n < kept.of) return;
        kept.entries = answer.entries;
        kept.of = n;
        kept.current = last;
        this.#trim();
      } else if (last) {
        kept.entries = undefined;
        if (awaited) kept.failed = { error: answer.error, at: Date.now() };
      } else return;
      if (!awaited) return;
      kept.awaited = !last;
      // the views read all their folders again now: that alone asks no storage that failed
      for (const { failed } of this.#kept.values()) if (failed) failed.at = Date.now();
      this.#arrived();
    };
    asked.then(
      (entries) => settle({ entries }),
      (error) => settle({ error }),
    );
    return asked;
  }

  #trim() {
    let entries = 0;
    for (const kept of this.#kept.values()) entries += kept.entries?.length ?? 0;
    for (const [uri, kept] of this.#kept) {
      if (this.#kept.size <= MAX_FOLDERS && entries <= MAX_ENTRIES) return;
      if (kept.asked || Date.now() - kept.used < USED) continue;
      this.#kept.delete(uri);
      entries -= kept.entries?.length ?? 0;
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
        this.#stale(kept);
  }

  /** All of them are listed again. */
  clear(): void {
    for (const kept of this.#kept.values()) this.#stale(kept);
  }

  #stale(kept: Kept) {
    kept.current = false;
    kept.asked = undefined;
    kept.failed = undefined;
  }
}
