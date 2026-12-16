// The explorer's state over a composite FilesApi (`/<mount>/<path>`) and its mounts, without React
// or the DOM (tests/explorer-model.test.ts): which folders are expanded, their listings, why a
// folder could not be listed, the selection, the clipboard (copy or cut) and the folder a drag
// hovers. Views follow it with `observe` (React: `useSyncExternalStore(model.observe,
// model.getState)`); the commands change it through its actions.

import type { FilesApi } from "@statewalker/webrun-files";
import {
  childOf,
  type EntryInfo,
  type FileTypeData,
  filesError,
  isHidden,
  isMountRoot,
  isWithin,
  type MountInfo,
  mimeTypeOf,
  mountOf,
  parentOf,
  pathOf,
  rebase,
  sortEntries,
  uriOf,
} from "./model.js";

export interface ExplorerState {
  /** The mount roots, in order. */
  readonly roots: readonly string[];
  /** The mounts behind the roots (title, icon, whether available and why not). */
  readonly mounts: readonly MountInfo[];
  readonly expanded: ReadonlySet<string>;
  /** Each listed folder's entries, by URI. */
  readonly children: ReadonlyMap<string, readonly EntryInfo[]>;
  /** Why a folder could not be listed, by URI. */
  readonly errors: ReadonlyMap<string, string>;
  readonly selected?: string;
  readonly clipboard?: { readonly uris: readonly string[]; readonly mode: "copy" | "cut" };
  /** The folder a drag hovers (drop target). */
  readonly dropTarget?: string;
}

/** A composite FilesApi (`/<mount>/<path>`) and the mounts it holds. */
export interface ExplorerStorage {
  readonly files: FilesApi;
  readonly mounts: readonly MountInfo[];
}

/** How folders are listed: hidden entries, the order, the file types naming MIME types. */
export interface ListingOptions {
  /** Show entries whose name starts with a dot (default false). */
  readonly showHidden?: boolean;
  /** Folders before files (default true). */
  readonly foldersFirst?: boolean;
  /** File types beyond the built-in ones (the `file-types` point). */
  readonly fileTypes?: readonly FileTypeData[];
}

export interface ExplorerModelOptions {
  /**
   * The storage, or a function giving it as it is now: read when the explorer starts, refreshes,
   * and before each listing (a composite rebuilt when the mounts change is picked up).
   */
  readonly storage: ExplorerStorage | (() => ExplorerStorage | Promise<ExplorerStorage>);
  /** How folders are listed, read before each listing (settings may change). */
  readonly listing?: ListingOptions | (() => ListingOptions);
  /**
   * Resolves once the mounts being resolved have settled (contributed mounts, a reload's open
   * tabs): a folder in a mount not known yet waits for it, once, before it is refused
   * (statewalker/statewalker-platform#161). None: refused at once.
   */
  readonly settled?: () => Promise<void>;
  /** A mount's name in the interface language, in the errors it shows (its `title` by default). */
  readonly label?: (mount: MountInfo) => string;
}

/**
 * A folder's entries in a composite FilesApi, in the explorer's order; hidden ones only when
 * asked. A `FilesError` when nothing is at `uri` or it is a file.
 */
export async function listFolder(
  files: FilesApi,
  uri: string,
  options: ListingOptions = {},
): Promise<EntryInfo[]> {
  const path = pathOf(uri);
  if (path !== "/" && !isMountRoot(uri)) {
    const stats = await files.stats(path);
    if (!stats) throw filesError("missing", { uri }, "{uri} does not exist");
    if (stats.kind !== "directory")
      throw filesError("not-a-folder", { uri }, "{uri} is not a folder");
  }
  const entries: EntryInfo[] = [];
  for await (const info of files.list(path)) {
    if (!options.showHidden && isHidden(info.name)) continue;
    const child = childOf(uri, info.name);
    entries.push(
      info.kind === "directory"
        ? { uri: child, name: info.name, kind: "directory", size: 0, mtime: 0 }
        : {
            uri: child,
            name: info.name,
            kind: "file",
            size: info.size,
            mtime: info.lastModified,
            mimeType: mimeTypeOf(info.name, options.fileTypes),
          },
    );
  }
  return sortEntries(entries, options.foldersFirst ?? true);
}

const rootOf = (mount: MountInfo) => uriOf(`/${mount.id}`);

const EMPTY: ExplorerState = {
  roots: [],
  mounts: [],
  expanded: new Set(),
  children: new Map(),
  errors: new Map(),
};

export class ExplorerModel {
  readonly #storage: () => Promise<ExplorerStorage>;
  readonly #listing: () => ListingOptions;
  readonly #settled: () => Promise<void>;
  readonly #waits: boolean;
  readonly #label: (mount: MountInfo) => string;
  readonly #listeners = new Set<(state: ExplorerState) => void>();
  #state: ExplorerState = EMPTY;
  #started: Promise<void> | undefined;

  constructor(options: ExplorerModelOptions) {
    const { storage, listing } = options;
    this.#storage = async () => (typeof storage === "function" ? storage() : storage);
    this.#listing = typeof listing === "function" ? listing : () => listing ?? {};
    this.#settled = options.settled ?? (async () => {});
    this.#waits = options.settled !== undefined;
    this.#label = options.label ?? ((mount) => mount.title);
  }

  /** The state now. */
  readonly getState = (): ExplorerState => this.#state;

  /**
   * Follow the state: `listener` is called with the new state after each change. Returns a
   * disposer (the shape `useSyncExternalStore` subscribes with).
   */
  readonly observe = (listener: (state: ExplorerState) => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  #set(next: Partial<ExplorerState>): void {
    this.#state = { ...this.#state, ...next };
    for (const listener of [...this.#listeners]) listener(this.#state);
  }

  /** Whether `start` was called. */
  get started(): boolean {
    return this.#started !== undefined;
  }

  /** Read the mounts and expand the first one (once). */
  start(): Promise<void> {
    this.#started ??= (async () => {
      const { mounts } = await this.#storage();
      const all = mounts.map(rootOf);
      this.#set({ roots: all, mounts, expanded: new Set(all.slice(0, 1)) });
      await Promise.all(all.slice(0, 1).map((uri) => this.load(uri)));
    })();
    return this.#started;
  }

  /**
   * The mounts changed (one appeared, changed or went): the roots follow, what was under a gone or
   * unavailable mount is dropped, and the shown folders of the others listed again. Nothing before
   * `start`.
   */
  setMounts(next: readonly MountInfo[]): void {
    if (!this.#started) return;
    const state = this.#state;
    const roots = next.map(rootOf);
    const usable = next.filter((m) => m.status === "ready").map(rootOf);
    const keep = (uri: string) => usable.some((root) => isWithin(uri, root));
    const expanded = new Set([...state.expanded].filter(keep));
    // A mount that came back (or appeared) where it was expanded before lists again on expand.
    const children = new Map([...state.children].filter(([uri]) => keep(uri)));
    const errors = new Map([...state.errors].filter(([uri]) => keep(uri)));
    const selected =
      state.selected && roots.some((r) => isWithin(state.selected ?? "", r))
        ? state.selected
        : undefined;
    const clip = state.clipboard?.uris.filter(keep);
    this.#set({
      roots,
      mounts: next,
      expanded,
      children,
      errors,
      selected,
      clipboard: state.clipboard && clip?.length ? { ...state.clipboard, uris: clip } : undefined,
    });
    for (const uri of expanded) void this.load(uri);
  }

  /** List a folder into the state (its error kept when it cannot be listed). */
  async load(uri: string): Promise<void> {
    try {
      const id = mountOf(uri);
      let storage = await this.#storage();
      let mount = storage.mounts.find((m) => m.id === id);
      if (!mount && this.#waits) {
        // Not known yet: perhaps still being resolved. Asked again once the mounts settled.
        await this.#settled();
        storage = await this.#storage();
        mount = storage.mounts.find((m) => m.id === id);
      }
      const { files } = storage;
      if (!mount) throw filesError("no-mount", { uri }, "no mount holds {uri}");
      if (mount.status !== "ready")
        throw filesError(
          "unavailable",
          { mount: this.#label(mount), reason: mount.reason ?? "" },
          "{mount} is unavailable: {reason}",
        );
      const entries = await listFolder(files, uri, this.#listing());
      const children = new Map(this.#state.children);
      children.set(uri, entries);
      const errors = new Map(this.#state.errors);
      errors.delete(uri);
      this.#set({ children, errors });
    } catch (error) {
      const errors = new Map(this.#state.errors);
      errors.set(uri, error instanceof Error ? error.message : String(error));
      this.#set({ errors });
    }
  }

  async expand(uri: string): Promise<void> {
    if (!this.#state.expanded.has(uri))
      this.#set({ expanded: new Set([...this.#state.expanded, uri]) });
    await this.load(uri);
  }

  collapse(uri: string): void {
    if (!this.#state.expanded.has(uri)) return;
    const expanded = new Set(this.#state.expanded);
    expanded.delete(uri);
    this.#set({ expanded });
  }

  async toggle(uri: string): Promise<void> {
    if (this.#state.expanded.has(uri)) this.collapse(uri);
    else await this.expand(uri);
  }

  collapseAll(): void {
    this.#set({ expanded: new Set() });
  }

  select(uri: string | undefined): void {
    if (this.#state.selected !== uri) this.#set({ selected: uri });
  }

  setClipboard(clipboard: ExplorerState["clipboard"]): void {
    this.#set({ clipboard });
  }

  setDropTarget(uri: string | undefined): void {
    if (this.#state.dropTarget !== uri) this.#set({ dropTarget: uri });
  }

  /** Read the mounts again, list every expanded folder again, drop the listings of the others. */
  async refresh(): Promise<void> {
    const { mounts } = await this.#storage();
    this.#set({ roots: mounts.map(rootOf), mounts });
    const children = new Map(this.#state.children);
    for (const uri of children.keys()) if (!this.#state.expanded.has(uri)) children.delete(uri);
    this.#set({ children });
    await Promise.all([...this.#state.expanded].map((uri) => this.load(uri)));
  }

  /** Expand the folders down to `uri` and select it. */
  async reveal(uri: string): Promise<void> {
    const segments = pathOf(uri).split("/").filter(Boolean);
    for (let i = 1; i < segments.length; i++)
      await this.expand(uriOf(`/${segments.slice(0, i).join("/")}`));
    this.select(uri);
  }

  /**
   * An entry moved (renamed) or removed (`to` undefined): the expanded folders, the selection and
   * the clipboard inside it re-keyed or dropped. Returns the folders whose listings changed (the
   * caller lists them again, through `changed` or its own change events).
   */
  entryMoved(from: string, to?: string): string[] {
    const state = this.#state;
    const move = (uri: string) =>
      isWithin(uri, from) ? (to ? rebase(uri, from, to) : undefined) : uri;
    const expanded = new Set<string>();
    for (const uri of state.expanded) {
      const next = move(uri);
      if (next) expanded.add(next);
    }
    const selected = state.selected ? move(state.selected) : undefined;
    const clip = state.clipboard?.uris.flatMap((uri) => move(uri) ?? []);
    this.#set({
      expanded,
      selected,
      clipboard: state.clipboard && clip?.length ? { ...state.clipboard, uris: clip } : undefined,
    });
    return [parentOf(from), ...(to ? [parentOf(to)] : [])];
  }

  /** These folders' listings changed: list again those shown (expanded, or listed). */
  changed(folders: readonly string[]): void {
    for (const folder of folders)
      if (this.#state.expanded.has(folder) || this.#state.children.has(folder))
        void this.load(folder);
  }
}
